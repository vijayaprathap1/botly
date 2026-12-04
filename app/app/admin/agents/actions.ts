"use server";
// Agent org actions. Super admin only (requireAdmin on every call). Nothing here sends an
// email or WhatsApp message: approving a message draft only marks it ready to send by hand.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { agentByKey, type Cadence } from "@/lib/agents";
import { executeApproval } from "@/lib/agent-ops/approve";
import { startPass } from "@/lib/agent-ops/github";
import { saveSetting, type AgentApproval } from "@/lib/agent-ops/store";
import { createFounderTask } from "@/lib/agent-ops/tasks";
import { requireAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };
const fail = (e: unknown): ActionResult => ({ ok: false, error: e instanceof Error ? e.message : String(e) });
const refresh = () => revalidatePath("/app/admin/agents", "layout");

const Patch = z.object({
  enabled: z.boolean().optional(),
  cadence: z.enum(["daily", "weekly", "monthly", "manual"]).optional(),
  max_turns: z.number().int().min(5).max(80).optional(),
});

export async function saveAgentSettingAction(key: string, patch: { enabled?: boolean; cadence?: Cadence; max_turns?: number }): Promise<ActionResult> {
  try {
    const s = await requireAdmin();
    if (key !== "*" && agentByKey(key)?.runtime !== "actions") throw new Error("This agent has no schedule");
    await saveSetting(supabaseAdmin(), s.userId, key, Patch.parse(patch));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const STARTED = "Started on GitHub. Follow it on the Board: it shows each step live.";
const WAITS = "Queued. GitHub is not set up for Run now (GITHUB_AGENTS_TOKEN), so it runs in the 07:00 IST pass.";

export async function runNowAction(key: string, task: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (agentByKey(key)?.runtime !== "actions") throw new Error("This agent does not run in GitHub Actions");
    const t = String(task ?? "").trim().slice(0, 2000);
    await createFounderTask(supabaseAdmin(), { to: key, title: t ? t.slice(0, 120) : "Run now: standing job", brief: t || "Do your standing job on the latest data." });
    const started = await startPass(key);
    refresh();
    return { ok: true, message: started ? STARTED : WAITS };
  } catch (e) {
    return fail(e);
  }
}

const GiveTask = z.object({ to: z.string(), title: z.string().trim().min(3).max(200), brief: z.string().trim().min(10).max(6000) });

/** The founder gives any team agent a task (fullstack-dev included: that builds a pull request). */
export async function giveTaskAction(input: { to: string; title: string; brief: string }): Promise<ActionResult> {
  try {
    await requireAdmin();
    const p = GiveTask.parse(input);
    const def = agentByKey(p.to);
    if (!def || def.runtime === "sales") throw new Error("Pick a team agent");
    await createFounderTask(supabaseAdmin(), { to: p.to, title: p.title, brief: p.brief });
    const started = await startPass(p.to);
    refresh();
    return { ok: true, message: started ? STARTED : WAITS };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelTaskAction(id: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!z.string().uuid().safeParse(id).success) throw new Error("Bad id");
    const { data } = await supabaseAdmin().from("agent_tasks").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", id).eq("status", "queued").select("id");
    if (!data?.length) throw new Error("Only queued tasks can be cancelled");
    refresh();
    return { ok: true, message: "Cancelled." };
  } catch (e) {
    return fail(e);
  }
}

/** Starts a pass for everything queued (after you switch an agent on, for example). */
export async function startPassAction(): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!(await startPass(""))) throw new Error("Add GITHUB_AGENTS_TOKEN and GITHUB_AGENTS_REPO in Vercel to start passes from here.");
    return { ok: true, message: STARTED };
  } catch (e) {
    return fail(e);
  }
}

async function loadApproval(id: string): Promise<AgentApproval> {
  if (!z.string().uuid().safeParse(id).success) throw new Error("Bad id");
  const { data, error } = await supabaseAdmin().from("agent_approvals").select("*").eq("id", id).single();
  if (error || !data) throw new Error("Not found");
  return data as AgentApproval;
}

export async function decideApprovalAction(id: string, decision: "approve" | "reject", body?: string, opts: { build?: boolean } = {}): Promise<ActionResult> {
  try {
    const s = await requireAdmin();
    const a = await loadApproval(id);
    if (a.status !== "pending") throw new Error(`Already ${a.status}`);
    const db = supabaseAdmin();
    const stamp = { decided_by: s.userId, decided_at: new Date().toISOString() };
    if (decision === "reject") {
      await db.from("agent_approvals").update({ status: "rejected", ...stamp }).eq("id", id).eq("status", "pending");
      refresh();
      return { ok: true, message: "Rejected." };
    }
    const edited = typeof body === "string" && body.trim() ? body.trim().slice(0, 20_000) : undefined;
    // Claim it first so a double click cannot run it twice.
    const { data: claimed } = await db.from("agent_approvals").update({ status: "approved", ...stamp }).eq("id", id).eq("status", "pending").select("id");
    if (!claimed?.length) throw new Error("Someone already decided this one");
    try {
      const r = await executeApproval(db, a, s.userId, { body: edited });
      const payload = edited && a.action_type === "message_draft" ? { ...a.payload, body: edited } : a.payload;
      await db.from("agent_approvals").update({ status: r.status, result: r.result, payload }).eq("id", id);
      let message = r.result;
      if (a.action_type === "github_issue" && opts.build) {
        // The approved issue goes to the builder: it opens a pull request, QA reviews it, you merge.
        const num = Number(/\/issues\/(\d+)/.exec(r.result)?.[1]) || undefined;
        const issueBody = edited ?? String((a.payload as { body?: string }).body ?? "");
        await createFounderTask(db, {
          to: "fullstack-dev",
          title: num ? `#${num} ${a.title}` : a.title,
          brief: `Build this approved GitHub issue${r.result.startsWith("https://") ? ` (${r.result})` : ""}.

# ${a.title}

${issueBody}`,
          context: { issue_url: r.result.startsWith("https://") ? r.result : null, issue_number: num ?? null },
        });
        message = (await startPass("fullstack-dev")) ? `${r.result} · Build started: follow it on the Board.` : `${r.result} · Build queued for the 07:00 pass.`;
      }
      refresh();
      return { ok: true, message };
    } catch (e) {
      await db.from("agent_approvals").update({ status: "failed", result: e instanceof Error ? e.message : String(e) }).eq("id", id);
      refresh();
      throw e;
    }
  } catch (e) {
    return fail(e);
  }
}

export async function markSentAction(id: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    const a = await loadApproval(id);
    if (a.action_type !== "message_draft" || a.status !== "approved") throw new Error("Only approved drafts can be marked sent");
    await supabaseAdmin().from("agent_approvals").update({ status: "done", result: `Sent by hand on ${new Date().toISOString().slice(0, 10)}.` }).eq("id", id);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
