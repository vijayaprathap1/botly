import type { Metadata } from "next";
import Link from "next/link";
import { Bot, Inbox, KanbanSquare, Loader2, Lock } from "lucide-react";
import { Badge, btn, Card, Notice, PageHeader } from "@/components/ui";
import { AGENTS, agentHref, DEPARTMENTS } from "@/lib/agents";
import { effective, getSettings, lastRuns, type AgentRun, type AgentSetting } from "@/lib/agent-ops/store";
import { requireAdmin } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { MasterSwitch } from "./client";

export const metadata: Metadata = { title: "Agents" };

async function salesStats() {
  const db = supabaseAdmin();
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const [all, due, drafts] = await Promise.all([
    db.from("sales_prospects").select("id", { count: "exact", head: true }),
    db.from("sales_prospects").select("id", { count: "exact", head: true }).lte("next_action_at", today.toISOString()).not("stage", "in", "(paid,lost)"),
    db.from("sales_touches").select("id", { count: "exact", head: true }).is("sent_at", null),
  ]);
  if (all.error) return null; // migration 0018 not applied yet
  return `${all.count ?? 0} prospects · ${due.count ?? 0} due today · ${drafts.count ?? 0} drafts to send`;
}

// One accent per department, so the org reads at a glance (the agents area is super admin only,
// which always uses the dark theme).
const DEPT_STYLE = {
  leadership: { chip: "bg-violet-500/15 text-violet-300 ring-1 ring-violet-400/25", line: "before:from-violet-500 before:to-fuchsia-400", dot: "bg-violet-400" },
  architecture: { chip: "bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/25", line: "before:from-sky-500 before:to-cyan-300", dot: "bg-sky-400" },
  engineering: { chip: "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/25", line: "before:from-emerald-500 before:to-teal-300", dot: "bg-emerald-400" },
  growth: { chip: "bg-pink-500/15 text-pink-300 ring-1 ring-pink-400/25", line: "before:from-pink-500 before:to-amber-300", dot: "bg-pink-400" },
} as const;

const RUNTIME_LABEL = { actions: "Scheduled (GitHub)", sales: "Sales agent", build: "Builds approved work" } as const;

export default async function AgentsPage() {
  await requireAdmin();
  const db = supabaseAdmin();
  let settings = new Map<string, AgentSetting>();
  let runs = new Map<string, AgentRun>();
  let pending = 0;
  let working: string[] = [];
  let queued = 0;
  let notReady = false;
  try {
    settings = await getSettings(db);
    runs = await lastRuns(db);
    pending = (await db.from("agent_approvals").select("id", { count: "exact", head: true }).in("status", ["pending", "approved"])).count ?? 0;
    working = ((await db.from("agent_runs").select("agent_key").eq("status", "running")).data ?? []).map((r) => r.agent_key as string);
    queued = (await db.from("agent_tasks").select("id", { count: "exact", head: true }).eq("status", "queued")).count ?? 0;
  } catch {
    notReady = true;
  }
  const sales = await salesStats().catch(() => null);
  const masterOn = settings.get("*")?.enabled !== false;

  return (
    <div>
      <PageHeader
        title="Agents"
        sub="Botly's internal team of AI agents. Only super admins see this; customers never do. Agents draft and propose; nothing leaves Botly or changes customer data until you approve it."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/app/admin/agents/board" className={btn.brand}>
              {working.length ? <Loader2 className="h-4 w-4 animate-spin" /> : <KanbanSquare className="h-4 w-4" />}Board{working.length ? ` · ${working.length} working` : queued ? ` · ${queued} queued` : ""}
            </Link>
            <Link href="/app/admin/agents/approvals" className={btn.secondary}>
              <Inbox className="h-4 w-4" />Approvals{pending ? ` (${pending})` : ""}
            </Link>
          </div>
        }
      />
      {notReady ? (
        <Notice tone="red">
          The agent tables aren&apos;t set up yet: run <code className="font-mono text-[12px]">supabase/migrations/0019_agents.sql</code> in the Supabase SQL editor, then reload. The Sales agent works without it.
        </Notice>
      ) : (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4">
          <p className="text-[13.5px] text-zinc-600">
            {masterOn ? "Agents are on. Each one you switched on runs at 07:00 IST on its schedule, then hands work to its teammates; follow it live on the Board." : "All agents are stopped. Nothing runs, even on Run now."}
          </p>
          <MasterSwitch on={masterOn} />
        </div>
      )}

      <div className="grid gap-8">
        {DEPARTMENTS.map((d) => (
          <section key={d.key}>
            <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-zinc-900"><span className={`h-2 w-2 rounded-full ${DEPT_STYLE[d.key].dot}`} />{d.name}</h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {AGENTS.filter((a) => a.department === d.key).map((a) => {
                const e = effective(settings, a.key);
                const last = runs.get(a.key);
                return (
                  <Link key={a.key} href={agentHref(a)} className="block rounded-xl transition hover:-translate-y-0.5">
                    <Card
                      className={`relative h-full overflow-hidden before:absolute before:inset-x-0 before:top-0 before:h-[2px] before:bg-linear-to-r before:content-[''] ${DEPT_STYLE[a.department].line}`}
                      title={a.name}
                      actions={
                        a.runtime === "actions" ? (
                          working.includes(a.key) ? (
                            <Badge tone="amber" dot>working…</Badge>
                          ) : (
                            <Badge tone={e.enabled && masterOn ? "green" : "gray"} dot>{e.enabled ? e.cadence : "off"}</Badge>
                          )
                        ) : working.includes(a.key) ? (
                          <Badge tone="amber" dot>building…</Badge>
                        ) : (
                          <Badge tone="gray"><Lock className="mr-1 inline h-3 w-3" />{RUNTIME_LABEL[a.runtime]}</Badge>
                        )
                      }
                    >
                      <div className="grid gap-2">
                        <div className="flex items-start gap-3">
                          <span className={`flex h-8 w-8 flex-none items-center justify-center rounded-lg ${DEPT_STYLE[a.department].chip}`}><Bot className="h-4 w-4" /></span>
                          <p className="text-[13px] text-zinc-600">{a.summary}</p>
                        </div>
                        <p className="text-[12px] text-zinc-500">
                          {a.runtime === "sales"
                            ? sales ?? "Run migration 0018 to set up the Sales agent."
                            : a.runtime === "build"
                              ? last
                                ? `Last build ${fmtDateTime(last.created_at)}: ${last.status === "done" ? last.summary ?? "done" : last.status}`
                                : "Approve a GitHub issue with “build it”, or give it a task on the Board."
                              : last
                                ? `Last run ${fmtDateTime(last.created_at)}: ${last.status === "done" ? last.summary ?? "done" : last.status}`
                                : "Never run."}
                        </p>
                      </div>
                    </Card>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
