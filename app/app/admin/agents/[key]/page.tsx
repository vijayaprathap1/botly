import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { agentByKey, DEPARTMENTS } from "@/lib/agents";
import { githubConfig } from "@/lib/agent-ops/github";
import { effective, getSettings, type AgentRun } from "@/lib/agent-ops/store";
import { requireAdmin } from "@/lib/auth";
import { fmtDateTime, fmtUsd } from "@/lib/format";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { AgentSettingsForm, RunNow } from "../client";

export const metadata: Metadata = { title: "Agent" };

const STATUS_TONE = { running: "amber", done: "green", failed: "red" } as const;
const TRIGGER_LABEL = { schedule: "scheduled", manual: "run now", task: "task" } as const;

async function promptText(key: string): Promise<string | null> {
  try {
    return await readFile(path.join(process.cwd(), ".claude", "agents", `${key}.md`), "utf8");
  } catch {
    return null;
  }
}

export default async function AgentPage({ params }: { params: Promise<{ key: string }> }) {
  await requireAdmin();
  const { key } = await params;
  const agent = agentByKey(key);
  if (!agent || agent.runtime === "sales") notFound();
  const db = supabaseAdmin();
  const [settings, { data: runRows, error }] = await Promise.all([
    getSettings(db).catch(() => null),
    db.from("agent_runs").select("*").eq("agent_key", key).order("created_at", { ascending: false }).limit(20),
  ]);
  const runs = (runRows ?? []) as AgentRun[];
  const e = settings ? effective(settings, key) : null;
  const prompt = await promptText(key);
  const dept = DEPARTMENTS.find((d) => d.key === agent.department)?.name;

  return (
    <div className="grid gap-4">
      <Link href="/app/admin/agents" className="text-[13px] text-zinc-500 hover:text-zinc-900">← Agents</Link>
      <PageHeader title={agent.name} sub={<>{dept} · {agent.summary}</>} />
      {error || !e ? <Notice tone="red">Run <code className="font-mono text-[12px]">supabase/migrations/0019_agents.sql</code> first.</Notice> : null}

      {agent.runtime === "build" ? (
        <Notice tone="blue">This agent writes code, so it never runs on a schedule. It builds when you approve a GitHub issue with “build it” (or give it a task on the <Link className="underline" href="/app/admin/agents/board">Board</Link>): it works on a new agent/* branch, opens a pull request, and QA reviews it. Nothing merges until you merge it.</Notice>
      ) : e ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Schedule">
            <AgentSettingsForm agent={key} enabled={e.enabled} cadence={e.cadence} maxTurns={e.maxTurns} />
            {!e.masterOn ? <p className="mt-3 text-[12.5px] text-red-600">All agents are stopped (master switch on the Agents page).</p> : null}
          </Card>
          <Card title="Run now">
            <RunNow agent={key} ready={githubConfig().ready} />
          </Card>
        </div>
      ) : null}

        <Card title="History" sub="Newest first. Proposed actions go to Approvals.">
          {runs.length ? (
            <div className="grid gap-2">
              {runs.map((r) => (
                <details key={r.id} className="rounded-lg border border-zinc-200 p-3">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-[13.5px]">
                    <Badge tone={STATUS_TONE[r.status]} dot>{r.status}</Badge>
                    <span className="text-zinc-500">{fmtDateTime(r.created_at)} · {TRIGGER_LABEL[r.trigger] ?? r.trigger}</span>
                    <span className="text-zinc-800">{r.summary ?? r.error ?? ""}</span>
                  </summary>
                  <div className="mt-3 grid gap-2 text-[12.5px] text-zinc-500">
                    <p>
                      {typeof r.meta.turns === "number" ? `${r.meta.turns} turns · ` : ""}
                      {typeof r.meta.cost_usd_estimate === "number" ? `≈${fmtUsd(r.meta.cost_usd_estimate)} API-equivalent (covered by your subscription) · ` : ""}
                      {typeof r.meta.queued === "number" ? `${r.meta.queued} proposed actions` : ""}
                      {typeof r.meta.handoffs === "number" && r.meta.handoffs ? ` · ${r.meta.handoffs} handed to teammates` : ""}
                      {typeof r.meta.pr_url === "string" ? <> · <a className="underline" href={r.meta.pr_url} target="_blank" rel="noreferrer">Pull request</a></> : null}
                      {r.github_run_url ? <> · <a className="underline" href={r.github_run_url} target="_blank" rel="noreferrer">GitHub run</a></> : null}
                    </p>
                    {r.error ? <Notice tone="red">{r.error}</Notice> : null}
                    {r.report_markdown ? <pre className="max-h-[600px] overflow-auto whitespace-pre-wrap rounded-lg bg-zinc-50 p-3 text-[12.5px] text-zinc-800">{r.report_markdown}</pre> : null}
                  </div>
                </details>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-zinc-500">No runs yet.</p>
          )}
        </Card>

      <Card title="Instructions" sub={<>From <code className="font-mono">.claude/agents/{key}.md</code>. Edit that file to change how it works.</>}>
        {prompt ? <pre className="max-h-[500px] overflow-auto whitespace-pre-wrap text-[12.5px] text-zinc-700">{prompt}</pre> : <p className="text-[13px] text-zinc-500">The prompt file is not bundled with this deployment; read it in the repository.</p>}
      </Card>
    </div>
  );
}
