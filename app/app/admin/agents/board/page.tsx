import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, ExternalLink, Loader2, MinusCircle, XCircle } from "lucide-react";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { AGENTS, agentByKey } from "@/lib/agents";
import { buildDigest, type Digest } from "@/lib/agent-ops/digest";
import { workflowRunJobs, type JobProgress } from "@/lib/agent-ops/github";
import type { AgentRun } from "@/lib/agent-ops/store";
import { dailyLimit, istDayStart, type AgentTask } from "@/lib/agent-ops/tasks";
import { requireAdmin } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { AutoRefresh, CancelTask, GiveTask, LiveFeed, StartPass } from "../client";

export const metadata: Metadata = { title: "Agent board" };

const nameOf = (k: string) => (k === "founder" ? "You" : agentByKey(k)?.name ?? k);
const TONE = { queued: "gray", running: "amber", done: "green", failed: "red", blocked: "red", cancelled: "gray" } as const;

function elapsed(from: string, now: number) {
  const m = Math.max(0, Math.round((now - new Date(from).getTime()) / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

function StepIcon({ status, conclusion }: { status: string; conclusion: string | null }) {
  if (status === "in_progress") return <Loader2 className="h-4 w-4 animate-spin text-amber-600" />;
  if (status !== "completed") return <Circle className="h-4 w-4 text-zinc-300" />;
  if (conclusion === "success") return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
  if (conclusion === "skipped") return <MinusCircle className="h-4 w-4 text-zinc-300" />;
  return <XCircle className="h-4 w-4 text-red-600" />;
}

/** The GitHub job doing this run: named after the agent, or "build <task id>" for the builder. */
function jobFor(run: AgentRun, jobs: JobProgress[] | null): JobProgress | null {
  if (!jobs) return null;
  const want = run.agent_key === "fullstack-dev" && run.task_id ? [`build ${run.task_id}`, `publish ${run.task_id}`] : [run.agent_key];
  const matches = jobs.filter((j) => want.some((w) => j.name === w || j.name.endsWith(` / ${w}`) || j.name.endsWith(`(${w})`)));
  return matches.find((j) => j.status === "in_progress") ?? matches[matches.length - 1] ?? null;
}

function DigestSummary({ d }: { d: Digest }) {
  const stat = (n: number, label: string, tone: string, line: string) => (
    <div className={`relative overflow-hidden rounded-xl border border-zinc-200 bg-white p-3.5 before:absolute before:inset-x-0 before:top-0 before:h-[2px] before:bg-linear-to-r before:content-[''] ${line}`}>
      <p className={`text-[24px] font-semibold tracking-[-0.02em] ${tone}`}>{n}</p>
      <p className="text-[12px] text-zinc-500">{label}</p>
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      {stat(d.done.length, "runs done (24 h)", "text-emerald-700", "before:from-emerald-500 before:to-teal-300")}
      {stat(d.handoffs.length, "handoffs between agents", "text-violet-300", "before:from-violet-500 before:to-fuchsia-400")}
      {stat(d.prs.length, "pull requests opened", "text-sky-300", "before:from-sky-500 before:to-cyan-300")}
      {stat(d.waiting.length, "waiting for you", d.waiting.length ? "text-amber-700" : "text-zinc-900", "before:from-amber-400 before:to-orange-400")}
      {stat(d.failed.length, "failed", d.failed.length ? "text-red-700" : "text-zinc-900", "before:from-rose-500 before:to-pink-400")}
    </div>
  );
}

function TaskLine({ t }: { t: AgentTask }) {
  const pr = typeof t.context.pr_url === "string" ? t.context.pr_url : null;
  return (
    <div className="grid gap-1 rounded-lg border border-zinc-200 bg-white p-3 text-[12.5px]">
      <p className="font-medium text-zinc-900">{t.title}</p>
      <p className="text-zinc-500">{nameOf(t.from_agent)} → <b className="text-zinc-700">{nameOf(t.to_agent)}</b> · {fmtDateTime(t.updated_at)}</p>
      {t.result_summary ? <p className="text-zinc-600">{t.result_summary}</p> : null}
      {t.error ? <p className="text-red-600">{t.error}</p> : null}
      <div className="flex gap-3">
        {pr ? <a className="inline-flex items-center gap-1 text-brand-700 underline" href={pr} target="_blank" rel="noreferrer">Pull request <ExternalLink className="h-3 w-3" /></a> : null}
        {t.status === "queued" ? <CancelTask id={t.id} /> : null}
      </div>
    </div>
  );
}

export default async function BoardPage() {
  await requireAdmin();
  const db = supabaseAdmin();
  const now = Date.now();
  const weekAgo = new Date(now - 7 * 86_400_000).toISOString();
  const [taskRes, runningRes, todayRes, digest] = await Promise.all([
    db.from("agent_tasks").select("*").or(`status.in.(queued,running),updated_at.gte."${weekAgo}"`).order("created_at", { ascending: false }).limit(300),
    db.from("agent_runs").select("*").eq("status", "running").order("created_at"),
    db.from("agent_runs").select("id", { count: "exact", head: true }).gte("created_at", istDayStart()),
    buildDigest(db).catch(() => null),
  ]);
  if (taskRes.error) {
    return (
      <div className="grid gap-4">
        <Link href="/app/admin/agents" className="text-[13px] text-zinc-500 hover:text-zinc-900">← Agents</Link>
        <PageHeader title="Board" />
        <Notice tone="red">Run <code className="font-mono text-[12px]">supabase/migrations/0020_agent_team.sql</code> in the Supabase SQL editor (after 0019), then reload.</Notice>
      </div>
    );
  }
  const tasks = (taskRes.data ?? []) as AgentTask[];
  const running = (runningRes.data ?? []) as AgentRun[];
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const runUrls = [...new Set(running.map((r) => r.github_run_url).filter(Boolean))] as string[];
  const jobsByUrl = new Map(await Promise.all(runUrls.slice(0, 4).map(async (u) => [u, await workflowRunJobs(u)] as const)));
  const queued = tasks.filter((t) => t.status === "queued");
  const live = running.length > 0 || queued.length > 0;

  // Chains: tasks grouped by their first task, oldest step first.
  const chains = new Map<string, AgentTask[]>();
  for (const t of [...tasks].reverse()) {
    const root = t.root_id ?? t.id;
    chains.set(root, [...(chains.get(root) ?? []), t]);
  }
  const multiStep = [...chains.values()].filter((c) => c.length > 1).slice(0, 12);

  const columns: { title: string; items: AgentTask[] }[] = [
    { title: "Queued", items: queued },
    { title: "Working", items: tasks.filter((t) => t.status === "running") },
    { title: "Done (7 days)", items: tasks.filter((t) => t.status === "done").slice(0, 30) },
    { title: "Failed / cancelled", items: tasks.filter((t) => ["failed", "blocked", "cancelled"].includes(t.status)).slice(0, 30) },
  ];

  return (
    <div className="grid gap-5">
      <Link href="/app/admin/agents" className="text-[13px] text-zinc-500 hover:text-zinc-900">← Agents</Link>
      <PageHeader
        title="Board"
        sub={`What the agent team is doing, live. Agents hand work to each other here; anything that leaves Botly waits in Approvals. ${todayRes.count ?? 0} of ${dailyLimit()} runs used today.`}
        actions={<div className="flex items-center gap-3"><AutoRefresh active={live} /><StartPass /></div>}
      />

      <Card title="Working now" sub="Live: each file the agent reads, each search and each write, within 2 seconds. Steps below come from the GitHub run.">
        <LiveFeed runIds={running.map((r) => r.id)} names={Object.fromEntries(AGENTS.map((a) => [a.key, a.name]))}>
        {running.length ? (
          <div className="grid gap-3">
            {running.map((r) => {
              const job = jobFor(r, jobsByUrl.get(r.github_run_url ?? "") ?? null);
              const task = r.task_id ? taskById.get(r.task_id) : null;
              return (
                <div key={r.id} className="grid gap-2 rounded-lg border border-amber-200 bg-amber-50/40 p-3">
                  <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
                    <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                    <b>{nameOf(r.agent_key)}</b>
                    <span className="text-zinc-500">· {elapsed(r.created_at, now)}</span>
                    {task ? <span className="text-zinc-700">· {task.title} <span className="text-zinc-500">(from {nameOf(task.from_agent)})</span></span> : <span className="text-zinc-500">· {r.trigger === "schedule" ? "scheduled run" : "run now"}</span>}
                    {r.github_run_url ? <a className="ml-auto inline-flex items-center gap-1 text-[12.5px] text-brand-700 underline" href={job?.html_url ?? r.github_run_url} target="_blank" rel="noreferrer">GitHub <ExternalLink className="h-3 w-3" /></a> : null}
                  </div>
                  {job ? (
                    <ol className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-zinc-600">
                      {job.steps.map((s, i) => <li key={i} className="flex items-center gap-1.5"><StepIcon status={s.status} conclusion={s.conclusion} />{s.name}</li>)}
                    </ol>
                  ) : (
                    <p className="text-[12px] text-zinc-500">{jobsByUrl.size ? "Waiting for GitHub to start the job…" : "Add GITHUB_AGENTS_TOKEN in Vercel to see each step here."}</p>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[13px] text-zinc-500">
            Nobody is working right now. {queued.length ? `${queued.length} task(s) queued: they start on the next pass (07:00 IST), or press “Run queued tasks now”.` : "The next pass is at 07:00 IST."}
          </p>
        )}
        </LiveFeed>
      </Card>

      {digest ? (
        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-zinc-900">Last 24 hours</h2>
            {digest.waiting.length ? <Link href="/app/admin/agents/approvals" className="text-[13px] font-medium text-amber-700 underline">{digest.waiting.length} waiting for you →</Link> : null}
          </div>
          <DigestSummary d={digest} />
        </div>
      ) : null}

      {multiStep.length ? (
        <Card title="Chains" sub="Work that passed between agents, start to finish.">
          <div className="grid gap-3">
            {multiStep.map((c) => (
              <div key={c[0]!.id} className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
                <span className="mr-1 text-zinc-500">{fmtDateTime(c[0]!.created_at)}</span>
                <span className="font-medium text-zinc-700">{nameOf(c[0]!.from_agent)}</span>
                {c.map((t) => (
                  <span key={t.id} className="inline-flex items-center gap-1.5">
                    <ArrowRight className="h-3.5 w-3.5 text-zinc-400" />
                    <span title={`${t.title}${t.error ? ` — ${t.error}` : ""}`}><Badge tone={TONE[t.status]} dot>{nameOf(t.to_agent)}</Badge></span>
                  </span>
                ))}
                <span className="ml-2 truncate text-zinc-500">{c[0]!.title}</span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-4">
        {columns.map((col) => (
          <section key={col.title} className="grid content-start gap-2 rounded-xl bg-zinc-50 p-3">
            <h3 className="text-[13px] font-semibold text-zinc-700">{col.title} <span className="font-normal text-zinc-400">{col.items.length}</span></h3>
            {col.items.length ? col.items.map((t) => <TaskLine key={t.id} t={t} />) : <p className="text-[12px] text-zinc-400">Nothing here.</p>}
          </section>
        ))}
      </div>

      <Card title="Give a task" sub="Start a chain yourself. The agent can hand parts to its teammates.">
        <GiveTask agents={AGENTS.filter((a) => a.runtime !== "sales").map((a) => ({ key: a.key, name: a.name }))} />
      </Card>
    </div>
  );
}
