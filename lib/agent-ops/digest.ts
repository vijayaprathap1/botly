// Daily digest of the agent team: what ran, what was handed on, pull requests opened, and what
// waits for the founder. Shown on Super admin → Agents and emailed by the daily cron
// (/api/cron/retention, 09:00 IST, after the 07:00 pass has finished).

import type { SupabaseClient } from "@supabase/supabase-js";
import { agentByKey } from "@/lib/agents";
import { escapeHtml, sendEmail } from "@/lib/notify/email";

export type Digest = {
  since: string;
  done: { agent: string; summary: string }[];
  failed: { agent: string; error: string }[];
  handoffs: { from: string; to: string; title: string; status: string }[];
  prs: { title: string; url: string }[];
  waiting: { title: string; type: string }[];
  queued: number;
  running: number;
};

const nameOf = (k: string) => (k === "founder" ? "You" : agentByKey(k)?.name ?? k);

export async function buildDigest(db: SupabaseClient, now = new Date(), hours = 24): Promise<Digest> {
  const since = new Date(now.getTime() - hours * 3_600_000).toISOString();
  const [runs, tasks, waiting, queued, running] = await Promise.all([
    db.from("agent_runs").select("agent_key, status, summary, error, meta").gte("created_at", since).in("status", ["done", "failed"]).order("created_at"),
    db.from("agent_tasks").select("from_agent, to_agent, title, status").gte("created_at", since).neq("from_agent", "founder").order("created_at"),
    db.from("agent_approvals").select("title, action_type").eq("status", "pending").order("created_at").limit(30),
    db.from("agent_tasks").select("id", { count: "exact", head: true }).eq("status", "queued"),
    db.from("agent_runs").select("id", { count: "exact", head: true }).eq("status", "running"),
  ]);
  const rows = (runs.data ?? []) as { agent_key: string; status: string; summary: string | null; error: string | null; meta: Record<string, unknown> | null }[];
  return {
    since,
    done: rows.filter((r) => r.status === "done").map((r) => ({ agent: nameOf(r.agent_key), summary: r.summary ?? "done" })),
    failed: rows.filter((r) => r.status === "failed").map((r) => ({ agent: nameOf(r.agent_key), error: (r.error ?? "failed").slice(0, 200) })),
    handoffs: (tasks.data ?? []).map((t) => ({ from: nameOf(t.from_agent), to: nameOf(t.to_agent), title: t.title, status: t.status })),
    prs: rows.filter((r) => typeof r.meta?.pr_url === "string" && r.status === "done").map((r) => ({ title: r.summary ?? "Pull request", url: String(r.meta!.pr_url) })),
    waiting: (waiting.data ?? []).map((a) => ({ title: a.title, type: a.action_type })),
    queued: queued.count ?? 0,
    running: running.count ?? 0,
  };
}

export const digestIsEmpty = (d: Digest) => !d.done.length && !d.failed.length && !d.waiting.length && !d.prs.length;

/** Plain-text lines, shared by the email and tests. */
export function digestLines(d: Digest): string[] {
  const out: string[] = [];
  out.push(`${d.done.length} runs finished, ${d.failed.length} failed, ${d.handoffs.length} handoffs, ${d.prs.length} pull requests, ${d.waiting.length} waiting for you.`);
  if (d.waiting.length) out.push("", "Waiting for you:", ...d.waiting.map((w) => `- ${w.title} (${w.type.replace("_", " ")})`));
  if (d.prs.length) out.push("", "Pull requests to review and merge:", ...d.prs.map((p) => `- ${p.title}: ${p.url}`));
  if (d.done.length) out.push("", "Done:", ...d.done.map((r) => `- ${r.agent}: ${r.summary}`));
  if (d.handoffs.length) out.push("", "Handoffs:", ...d.handoffs.map((h) => `- ${h.from} → ${h.to}: ${h.title} (${h.status})`));
  if (d.failed.length) out.push("", "Failed:", ...d.failed.map((r) => `- ${r.agent}: ${r.error}`));
  if (d.queued) out.push("", `${d.queued} task(s) still queued for the next pass.`);
  return out;
}

export async function emailDigest(db: SupabaseClient, now = new Date()): Promise<{ sent: boolean; reason?: string }> {
  const to = process.env.ALERT_EMAIL || (process.env.ADMIN_EMAILS ?? "").split(",")[0]?.trim();
  if (!to) return { sent: false, reason: "no ADMIN_EMAILS" };
  const d = await buildDigest(db, now);
  if (digestIsEmpty(d)) return { sent: false, reason: "nothing happened" };
  const app = (process.env.NEXT_PUBLIC_APP_URL ?? "https://botly.in").replace(/\/+$/, "");
  const lines = digestLines(d);
  const text = `${lines.join("\n")}\n\nOpen the board: ${app}/app/admin/agents/board`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;color:#18181b">${lines
    .map((l) => (l === "" ? "<br>" : l.startsWith("- ") ? `<div style="margin-left:12px">• ${escapeHtml(l.slice(2))}</div>` : `<div><b>${escapeHtml(l)}</b></div>`))
    .join("")}<p><a href="${app}/app/admin/agents/board">Open the agent board</a></p></div>`;
  const subject = `Agent team: ${d.waiting.length} waiting for you, ${d.prs.length} PR${d.prs.length === 1 ? "" : "s"}, ${d.done.length} done`;
  const r = await sendEmail({ to, subject, html, text });
  return r.sent ? { sent: true } : { sent: false, reason: r.error };
}
