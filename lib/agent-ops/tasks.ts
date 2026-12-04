// The agent team's task board (agent_tasks, migration 0020). Service role: dashboard callers
// must have passed requireAdmin(); the CLI runs only inside the agents workflow.
//
// Brakes, so a chain can never run away with the subscription's usage:
//   - only the handoffs in HANDOFFS (lib/agents.ts) are allowed;
//   - a chain is at most MAX_DEPTH steps deep;
//   - the same from→to handoff happens at most once per chain (no ping-pong);
//   - at most MAX_HANDOFFS_PER_RUN handoffs per run;
//   - the workflow runs at most dailyLimit() agent runs per IST day; the rest wait.

import type { SupabaseClient } from "@supabase/supabase-js";
import { agentByKey, HANDOFFS } from "@/lib/agents";

export type AgentTask = {
  id: string; created_at: string; updated_at: string; from_agent: string; to_agent: string; title: string; brief: string;
  context: Record<string, unknown>; parent_id: string | null; root_id: string | null; depth: number;
  status: "queued" | "running" | "done" | "failed" | "blocked" | "cancelled";
  source_run_id: string | null; run_id: string | null; result_summary: string | null; error: string | null;
};

export const MAX_DEPTH = 4;
export const MAX_HANDOFFS_PER_RUN = 3;
export const dailyLimit = () => {
  const n = Number(process.env.AGENTS_DAILY_LIMIT);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : 8;
};

/** Why a handoff is refused, or null when it may go on the board. Pure, for tests. */
export function handoffProblem(h: { from: string; to: string; parentDepth: number; chainPairs: Set<string>; enabled: (key: string) => boolean; parentContext?: Record<string, unknown> | null }): string | null {
  if (!(HANDOFFS[h.from] ?? []).includes(h.to)) return `${h.from} may not hand work to ${h.to}`;
  const def = agentByKey(h.to);
  if (!def || def.runtime === "sales") return `${h.to} is not a team agent`;
  if (h.parentDepth + 1 > MAX_DEPTH) return `the chain is already ${MAX_DEPTH} steps long`;
  if (h.chainPairs.has(`${h.from}>${h.to}`)) return `${h.from} already handed work to ${h.to} in this chain`;
  if (def.runtime === "actions" && !h.enabled(h.to)) return `${def.name} is switched off`;
  // Code is built only from work the founder approved. The one handoff to the builder (QA asking
  // for fixes) must come from reviewing a pull request that is already being built.
  if (def.runtime === "build") {
    const c = h.parentContext ?? {};
    if (typeof c.branch !== "string" || typeof c.pr_url !== "string" || !c.branch.startsWith("agent/")) return `${def.name} only takes fixes for a pull request it opened`;
  }
  return null;
}

/** Start of the current day in India, as an ISO timestamp. */
export function istDayStart(now = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60_000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 330 * 60_000).toISOString();
}

export async function runsToday(db: SupabaseClient, now = new Date()): Promise<number> {
  const { count } = await db.from("agent_runs").select("id", { count: "exact", head: true }).gte("created_at", istDayStart(now));
  return count ?? 0;
}

export async function getTask(db: SupabaseClient, id: string): Promise<AgentTask | null> {
  const { data } = await db.from("agent_tasks").select("*").eq("id", id).maybeSingle();
  return (data as AgentTask | null) ?? null;
}

export async function queuedTasks(db: SupabaseClient, limit = 50): Promise<AgentTask[]> {
  const { data, error } = await db.from("agent_tasks").select("*").eq("status", "queued").order("created_at").limit(limit);
  if (error) throw new Error(`agent_tasks: ${error.message}`);
  return (data ?? []) as AgentTask[];
}

/** A new chain started by the founder (Run now, Give a task, an approved issue to build). */
export async function createFounderTask(db: SupabaseClient, t: { to: string; title: string; brief: string; context?: Record<string, unknown> }): Promise<string> {
  const def = agentByKey(t.to);
  if (!def || def.runtime === "sales") throw new Error("Unknown agent");
  const id = crypto.randomUUID();
  const { error } = await db.from("agent_tasks").insert({
    id, root_id: id, from_agent: "founder", to_agent: t.to, title: t.title.slice(0, 200), brief: t.brief.slice(0, 8000), context: t.context ?? {},
  });
  if (error) throw new Error(`agent_tasks insert: ${error.message}`);
  return id;
}

/** queued → running, atomically. False when another run already took it. */
export async function claimTask(db: SupabaseClient, id: string, runId: string): Promise<boolean> {
  const { data } = await db.from("agent_tasks").update({ status: "running", run_id: runId, updated_at: new Date().toISOString() }).eq("id", id).eq("status", "queued").select("id");
  return Boolean(data?.length);
}

export async function finishTask(db: SupabaseClient, id: string, patch: { status: "done" | "failed" | "blocked" | "cancelled"; result_summary?: string; error?: string; context?: Record<string, unknown> }) {
  await db.from("agent_tasks").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
}

async function chainPairs(db: SupabaseClient, rootId: string | null): Promise<Set<string>> {
  if (!rootId) return new Set();
  const { data } = await db.from("agent_tasks").select("from_agent, to_agent").eq("root_id", rootId);
  return new Set((data ?? []).map((r) => `${r.from_agent}>${r.to_agent}`));
}

/**
 * Puts an agent's handoffs on the board, as children of the task it was working on (or as a
 * new chain for a scheduled run). Returns the refused ones with a reason for the run report.
 */
export async function saveHandoffs(
  db: SupabaseClient,
  from: string,
  runId: string,
  parent: AgentTask | null,
  handoffs: { title: string; to_agent: string; brief: string; context?: Record<string, unknown> }[],
  enabled: (key: string) => boolean,
): Promise<{ queued: number; refused: { title: string; reason: string }[] }> {
  const refused: { title: string; reason: string }[] = [];
  const rootId = parent?.root_id ?? parent?.id ?? null;
  const pairs = await chainPairs(db, rootId);
  let queued = 0;
  for (const h of handoffs) {
    if (queued >= MAX_HANDOFFS_PER_RUN) { refused.push({ title: h.title, reason: `at most ${MAX_HANDOFFS_PER_RUN} handoffs per run` }); continue; }
    const problem = handoffProblem({ from, to: h.to_agent, parentDepth: parent?.depth ?? 0, chainPairs: pairs, enabled, parentContext: parent?.context ?? null });
    if (problem) { refused.push({ title: h.title, reason: problem }); continue; }
    const id = crypto.randomUUID();
    const { error } = await db.from("agent_tasks").insert({
      id, root_id: rootId ?? id, parent_id: parent?.id ?? null, depth: (parent?.depth ?? 0) + (parent ? 1 : 0),
      from_agent: from, to_agent: h.to_agent, title: h.title, brief: h.brief, context: { ...(parent?.context ?? {}), ...(h.context ?? {}) }, source_run_id: runId,
    });
    if (error) { refused.push({ title: h.title, reason: error.message }); continue; }
    pairs.add(`${from}>${h.to_agent}`);
    queued++;
  }
  return { queued, refused };
}

/** After the builder opens a pull request, QA reviews it (QA may hand it back once for fixes). */
export async function queueReview(db: SupabaseClient, build: AgentTask, runId: string, pr: { pr_url: string; branch: string; base: string }) {
  if (build.depth >= MAX_DEPTH + 2) return; // a review after a fix round already happened
  const { error } = await db.from("agent_tasks").insert({
    root_id: build.root_id ?? build.id, parent_id: build.id, depth: build.depth + 1, from_agent: "fullstack-dev", to_agent: "qa-security-reviewer",
    title: `Review pull request: ${build.title}`.slice(0, 200),
    brief: `Review the pull request in snapshot.pull_request (${pr.pr_url}) against the checklist. Verdict PASS, FIX NEEDED or BLOCKER. If FIX NEEDED and the fixes are clear, hand it to fullstack-dev with the exact fixes; it will push them to the same branch. Never ask it to widen the change.`,
    context: { ...build.context, ...pr }, source_run_id: runId,
  });
  if (error) throw new Error(`agent_tasks insert: ${error.message}`);
}

/**
 * Runs still "running" after 2 hours died with their GitHub job (cancelled, runner lost).
 * Marks them and their tasks failed so the board does not show them as working forever.
 */
export async function sweepStale(db: SupabaseClient, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 2 * 3_600_000).toISOString();
  const { data } = await db.from("agent_runs").update({ status: "failed", error: "The GitHub job stopped before saving a result (cancelled or timed out).", finished_at: now.toISOString() })
    .eq("status", "running").lt("created_at", cutoff).select("id, task_id");
  const taskIds = (data ?? []).map((r) => r.task_id).filter(Boolean) as string[];
  if (taskIds.length) await db.from("agent_tasks").update({ status: "failed", error: "The run stopped before finishing.", updated_at: now.toISOString() }).in("id", taskIds).eq("status", "running");
  return data?.length ?? 0;
}
