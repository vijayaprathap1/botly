"use server";
// Agent org actions. Super admin only (requireAdmin on every call). Nothing here sends an
// email or WhatsApp message: approving a message draft only marks it ready to send by hand.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { agentByKey, type Cadence } from "@/lib/agents";
import { executeApproval } from "@/lib/agent-ops/approve";
import { dispatchAgent } from "@/lib/agent-ops/github";
import { saveSetting, type AgentApproval } from "@/lib/agent-ops/store";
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

export async function runNowAction(key: string, task: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (agentByKey(key)?.runtime !== "actions") throw new Error("This agent does not run in GitHub Actions");
    await dispatchAgent(key, String(task ?? "").trim());
    return { ok: true, message: "Started on GitHub. It appears in the history in a minute or two; reload to see it." };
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

export async function decideApprovalAction(id: string, decision: "approve" | "reject", body?: string): Promise<ActionResult> {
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
      refresh();
      return { ok: true, message: r.result };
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
