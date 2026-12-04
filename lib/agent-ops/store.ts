// Agent org data access (service role). Dashboard callers must have passed requireAdmin();
// the CLI runs only inside the agents workflow or on the founder's machine.

import type { SupabaseClient } from "@supabase/supabase-js";
import { AGENTS, agentByKey, isDue, type Cadence } from "@/lib/agents";
import type { AgentOutput, ProposedAction } from "./output";
import { finishTask, saveHandoffs, type AgentTask } from "./tasks";

export type AgentSetting = { key: string; enabled: boolean; cadence: Cadence | null; max_turns: number | null; updated_at: string };
export type AgentRun = {
  id: string; created_at: string; finished_at: string | null; agent_key: string; trigger: "schedule" | "manual" | "task"; task_id?: string | null;
  status: "running" | "done" | "failed"; summary: string | null; report_markdown: string | null; github_run_url: string | null;
  meta: Record<string, unknown>; error: string | null;
};
export type AgentApproval = {
  id: string; created_at: string; run_id: string | null; agent_key: string; action_type: Exclude<ProposedAction["type"], "handoff">; title: string;
  payload: Record<string, unknown>; status: "pending" | "approved" | "rejected" | "done" | "failed"; result: string | null; decided_at: string | null;
};

export const DEFAULT_MAX_TURNS = 30;

export async function getSettings(db: SupabaseClient): Promise<Map<string, AgentSetting>> {
  const { data, error } = await db.from("agent_settings").select("*");
  if (error) throw new Error(`agent_settings: ${error.message}`);
  return new Map(((data ?? []) as AgentSetting[]).map((s) => [s.key, s]));
}

export async function saveSetting(db: SupabaseClient, userId: string | null, key: string, patch: Partial<Pick<AgentSetting, "enabled" | "cadence" | "max_turns">>) {
  if (key !== "*" && !agentByKey(key)) throw new Error("Unknown agent");
  const { error } = await db.from("agent_settings").upsert({ key, ...patch, updated_at: new Date().toISOString(), updated_by: userId }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}

/** Effective settings for one agent: stored row over registry defaults. */
export function effective(settings: Map<string, AgentSetting>, key: string) {
  const def = agentByKey(key);
  const s = settings.get(key);
  return {
    enabled: Boolean(s?.enabled) && def?.runtime === "actions",
    cadence: (s?.cadence ?? def?.cadence ?? "manual") as Cadence,
    maxTurns: s?.max_turns ?? DEFAULT_MAX_TURNS,
    masterOn: settings.get("*")?.enabled !== false,
  };
}

export async function lastRuns(db: SupabaseClient): Promise<Map<string, AgentRun>> {
  const { data } = await db.from("agent_runs").select("*").order("created_at", { ascending: false }).limit(500);
  const m = new Map<string, AgentRun>();
  for (const r of (data ?? []) as AgentRun[]) if (!m.has(r.agent_key)) m.set(r.agent_key, r);
  return m;
}

/** Agents the daily schedule should run now. */
export async function dueAgents(db: SupabaseClient, now = new Date()): Promise<string[]> {
  const settings = await getSettings(db);
  if (settings.get("*")?.enabled === false) return [];
  const last = await lastRuns(db);
  return AGENTS.filter((a) => {
    const e = effective(settings, a.key);
    const prev = last.get(a.key);
    return e.enabled && isDue(e.cadence, prev ? new Date(prev.created_at) : null, now);
  }).map((a) => a.key);
}

export async function startRun(db: SupabaseClient, key: string, trigger: "schedule" | "manual" | "task", githubRunUrl: string | null, taskId: string | null = null): Promise<string> {
  const row: Record<string, unknown> = { agent_key: key, trigger, github_run_url: githubRunUrl };
  if (taskId) row.task_id = taskId;
  const { data, error } = await db.from("agent_runs").insert(row).select("id").single();
  if (error || !data) throw new Error(`agent_runs insert: ${error?.message}`);
  return data.id as string;
}

export async function finishRun(db: SupabaseClient, id: string, patch: { status: "done" | "failed"; summary?: string; report_markdown?: string; error?: string; meta?: Record<string, unknown> }) {
  const { error } = await db.from("agent_runs").update({ ...patch, finished_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(`agent_runs update: ${error.message}`);
}

/**
 * Checks every proposed action against the database before it is queued: the ids must exist
 * and belong together, and only actions this agent is allowed to propose get through.
 * Returns the rejected ones with a reason so the run report shows them.
 */
const ALLOWED: Record<string, ProposedAction["type"][]> = {
  "customer-success": ["kb_answer", "note"],
  "followup-closer": ["message_draft", "note"],
  "ceo-strategist": ["github_issue", "note"],
  "product-manager": ["github_issue", "note"],
  "cto-advisor": ["github_issue", "note"],
  "qa-security-reviewer": ["github_issue", "note"],
  "devops-sre": ["github_issue", "note"],
  "system-architect": ["github_issue", "note"],
  "solution-architect": ["note"],
  "ui-ux-designer": ["github_issue", "note"],
  "bizdev-analyst": ["note"],
  "content-marketer": ["note"],
  "fullstack-dev": ["note"],
};

export async function checkActions(db: SupabaseClient, key: string, actions: ProposedAction[]) {
  const ok: ProposedAction[] = [];
  const rejected: { title: string; reason: string }[] = [];
  for (const a of actions) {
    if (a.type === "handoff") continue; // checked by saveHandoffs
    if (!(ALLOWED[key] ?? ["note"]).includes(a.type)) {
      rejected.push({ title: a.title, reason: `${key} may not propose ${a.type}` });
      continue;
    }
    if (a.type === "kb_answer") {
      const { data: q } = await db.from("unanswered_questions").select("id, bot_id, status").eq("id", a.question_id).maybeSingle();
      if (!q || q.bot_id !== a.bot_id) { rejected.push({ title: a.title, reason: "question not found for that assistant" }); continue; }
      if (q.status !== "open") { rejected.push({ title: a.title, reason: `question is already ${q.status}` }); continue; }
      const { count } = await db.from("agent_approvals").select("id", { count: "exact", head: true }).eq("status", "pending").eq("action_type", "kb_answer").eq("payload->>question_id", a.question_id);
      if (count) { rejected.push({ title: a.title, reason: "an answer for this question is already waiting" }); continue; }
    }
    if (a.type === "message_draft") {
      const { data: org } = await db.from("organizations").select("id, is_demo, suspended").eq("id", a.org_id).maybeSingle();
      if (!org || org.is_demo || org.suspended) { rejected.push({ title: a.title, reason: "workspace not found, demo or suspended" }); continue; }
    }
    ok.push(a);
  }
  return { ok, rejected };
}

export async function saveOutput(db: SupabaseClient, runId: string, key: string, out: AgentOutput, meta: Record<string, unknown>, task: AgentTask | null = null) {
  const { ok, rejected } = await checkActions(db, key, out.actions);
  const settings = await getSettings(db).catch(() => new Map<string, AgentSetting>());
  const handoffs = out.actions.flatMap((a) => (a.type === "handoff" ? [{ title: a.title, to_agent: a.to_agent, brief: a.brief }] : []));
  const h = handoffs.length ? await saveHandoffs(db, key, runId, task, handoffs, (k) => effective(settings, k).enabled) : { queued: 0, refused: [] };
  rejected.push(...h.refused);
  if (ok.length) {
    const rows = ok.map(({ type, title, ...payload }) => ({ run_id: runId, agent_key: key, action_type: type, title, payload }));
    const { error } = await db.from("agent_approvals").insert(rows);
    if (error) throw new Error(`agent_approvals insert: ${error.message}`);
  }
  const note = rejected.length ? `\n\n---\n**Proposed actions not queued:**\n${rejected.map((r) => `- ${r.title}: ${r.reason}`).join("\n")}` : "";
  await finishRun(db, runId, { status: "done", summary: out.summary, report_markdown: out.report_markdown + note, meta: { ...meta, queued: ok.length, handoffs: h.queued, rejected: rejected.length } });
  if (task) await finishTask(db, task.id, { status: "done", result_summary: out.summary });
  return { queued: ok.length, handoffs: h.queued, rejected };
}
