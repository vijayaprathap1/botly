"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { CopyButton } from "@/components/client";
import { btn, inputClass, Notice } from "@/components/ui";
import type { Cadence } from "@/lib/agents";
import { cancelTaskAction, decideApprovalAction, giveTaskAction, markSentAction, runNowAction, saveAgentSettingAction, startPassAction, type ActionResult } from "./actions";

function useAction() {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<ActionResult | null>(null);
  const run = (fn: () => Promise<ActionResult>) => start(async () => setRes(await fn()));
  const msg = res ? (res.ok ? (res.message ? <Notice tone="green">{res.message}</Notice> : null) : <Notice tone="red">{res.error}</Notice>) : null;
  return { pending, run, msg };
}

export function MasterSwitch({ on }: { on: boolean }) {
  const a = useAction();
  return (
    <div className="grid gap-2">
      <button className={on ? btn.danger : btn.brand} disabled={a.pending} onClick={() => a.run(() => saveAgentSettingAction("*", { enabled: !on }))}>
        {on ? "Stop all agents" : "Resume agents"}
      </button>
      {a.msg}
    </div>
  );
}

export function AgentSettingsForm({ agent, enabled, cadence, maxTurns }: { agent: string; enabled: boolean; cadence: Cadence; maxTurns: number }) {
  const a = useAction();
  const [c, setC] = useState(cadence);
  const [t, setT] = useState(maxTurns);
  return (
    <div className="grid gap-3">
      <label className="flex items-center gap-2 text-[14px]">
        <input type="checkbox" defaultChecked={enabled} disabled={a.pending} onChange={(e) => a.run(() => saveAgentSettingAction(agent, { enabled: e.target.checked }))} />
        Runs on its schedule
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[13px] text-zinc-600">How often
          <select className={`${inputClass} mt-1`} value={c} onChange={(e) => setC(e.target.value as Cadence)}>
            <option value="daily">Daily (07:00 IST)</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="manual">Only when I press Run now</option>
          </select>
        </label>
        <label className="text-[13px] text-zinc-600">Max turns per run
          <input type="number" min={5} max={80} className={`${inputClass} mt-1 w-28`} value={t} onChange={(e) => setT(Number(e.target.value))} />
        </label>
        <button className={btn.secondary} disabled={a.pending} onClick={() => a.run(() => saveAgentSettingAction(agent, { cadence: c, max_turns: t }))}>Save</button>
      </div>
      {a.msg}
    </div>
  );
}

export function RunNow({ agent, ready }: { agent: string; ready: boolean }) {
  const a = useAction();
  const [task, setTask] = useState("");
  return (
    <div className="grid gap-2">
      <textarea rows={2} className={inputClass} placeholder="Optional: what should it look at this time?" value={task} onChange={(e) => setTask(e.target.value)} maxLength={2000} />
      <div>
        <button className={btn.brand} disabled={a.pending || !ready} onClick={() => a.run(() => runNowAction(agent, task))}>{a.pending ? "Starting…" : "Run now"}</button>
      </div>
      {!ready ? <p className="text-[12.5px] text-zinc-500">Add GITHUB_AGENTS_TOKEN and GITHUB_AGENTS_REPO to enable Run now (see agents/README.md).</p> : null}
      {a.msg}
    </div>
  );
}

export function ApprovalActions({ id, type, status, body }: { id: string; type: string; status: string; body: string }) {
  const a = useAction();
  const [text, setText] = useState(body);
  const editable = status === "pending" && type !== "note";
  const [build, setBuild] = useState(true);
  return (
    <div className="grid gap-2">
      {editable ? <textarea rows={Math.min(12, Math.max(3, text.split("\n").length + 1))} className={`${inputClass} font-mono text-[12.5px]`} value={text} onChange={(e) => setText(e.target.value)} /> : <pre className="whitespace-pre-wrap rounded-lg bg-zinc-50 p-3 text-[12.5px] text-zinc-700">{text}</pre>}
      {type === "github_issue" && status === "pending" ? (
        <label className="flex items-center gap-2 text-[13px] text-zinc-600">
          <input type="checkbox" checked={build} onChange={(e) => setBuild(e.target.checked)} />
          Then build it: Full-Stack Dev opens a pull request, QA reviews it, you merge
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {status === "pending" ? (
          <>
            <button className={btn.brand} disabled={a.pending} onClick={() => a.run(() => decideApprovalAction(id, "approve", text !== body ? text : undefined, { build: type === "github_issue" && build }))}>
              {type === "kb_answer" ? "Approve and add to knowledge" : type === "github_issue" ? (build ? "Approve, open issue and build" : "Approve and open issue") : type === "message_draft" ? "Approve draft" : "Mark read"}
            </button>
            {type !== "note" ? <button className={btn.secondary} disabled={a.pending} onClick={() => a.run(() => decideApprovalAction(id, "reject"))}>Reject</button> : null}
          </>
        ) : null}
        {type === "message_draft" && status === "approved" ? (
          <>
            <CopyButton text={text} label="Copy message" className={btn.secondary} />
            <button className={btn.secondary} disabled={a.pending} onClick={() => a.run(() => markSentAction(id))}>I sent it</button>
          </>
        ) : null}
      </div>
      {a.msg}
    </div>
  );
}

/** Reloads the server data every few seconds while agents are working. */
export function AutoRefresh({ active, seconds = 8 }: { active: boolean; seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [active, seconds, router]);
  return active ? (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-zinc-500">
      <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />Live · updates every {seconds}s
    </span>
  ) : null;
}

export function GiveTask({ agents }: { agents: { key: string; name: string }[] }) {
  const a = useAction();
  const [to, setTo] = useState(agents[0]?.key ?? "");
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <select className={`${inputClass} w-56`} value={to} onChange={(e) => setTo(e.target.value)}>
          {agents.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
        </select>
        <input className={`${inputClass} min-w-[240px] flex-1`} placeholder="Task title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <textarea rows={3} className={inputClass} placeholder="What should it do, and why? The agent may hand parts to its teammates." value={brief} maxLength={6000} onChange={(e) => setBrief(e.target.value)} />
      {to === "fullstack-dev" ? <p className="text-[12.5px] text-amber-700">Full-Stack Dev writes code: it opens a pull request on a new branch. QA reviews it; nothing merges until you do.</p> : null}
      <div>
        <button className={btn.brand} disabled={a.pending || title.trim().length < 3 || brief.trim().length < 10} onClick={() => a.run(async () => {
          const r = await giveTaskAction({ to, title, brief });
          if (r.ok) { setTitle(""); setBrief(""); }
          return r;
        })}>{a.pending ? "Starting…" : "Give task"}</button>
      </div>
      {a.msg}
    </div>
  );
}

export function CancelTask({ id }: { id: string }) {
  const a = useAction();
  return (
    <span className="inline-grid gap-1">
      <button className="text-[12px] text-zinc-500 underline hover:text-red-600" disabled={a.pending} onClick={() => a.run(() => cancelTaskAction(id))}>Cancel</button>
      {a.msg}
    </span>
  );
}

export function StartPass() {
  const a = useAction();
  return (
    <div className="grid gap-2">
      <button className={btn.secondary} disabled={a.pending} onClick={() => a.run(() => startPassAction())}>{a.pending ? "Starting…" : "Run queued tasks now"}</button>
      {a.msg}
    </div>
  );
}

type LiveEvent = { id: number; run_id: string; at: string; kind: "tool" | "text" | "status"; text: string };
type LiveRun = { id: string; agent_key: string; created_at: string; events: LiveEvent[] };

const ago = (iso: string, now: number) => {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

/**
 * Live activity of the agents working right now: polls every 2 s, so each file read, search
 * and write shows up within seconds. Reloads the page when a run starts or finishes.
 */
export function LiveFeed({ runIds, names, children }: { runIds: string[]; names: Record<string, string>; children?: React.ReactNode }) {
  const router = useRouter();
  const [runs, setRuns] = useState<LiveRun[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const known = runIds.join(",");
  useEffect(() => {
    let stop = false;
    const poll = async () => {
      try {
        const r = await fetch("/api/admin/agents/live", { cache: "no-store" });
        if (!r.ok) return;
        const data = (await r.json()) as { runs: LiveRun[] };
        if (stop) return;
        setRuns(data.runs);
        if (data.runs.map((x) => x.id).join(",") !== known) router.refresh(); // a run started or finished
      } catch { /* try again next tick */ }
    };
    void poll();
    const p = setInterval(poll, 2000);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => { stop = true; clearInterval(p); clearInterval(t); };
  }, [known, router]);

  if (!runs?.length) return <>{children}</>;
  return (
    <div className="grid gap-3">
      {runs.map((run) => {
        const last = run.events[run.events.length - 1];
        // The agent is done once it reports Finished/Stopped; its report is saved when the pass ends.
        const finished = last?.kind === "status" && /^(Finished|Stopped)/.test(last.text);
        return (
          <div key={run.id} className="grid gap-2 rounded-lg border border-zinc-200 bg-zinc-950 p-3 font-mono text-[12px] text-zinc-300">
            <div className="flex flex-wrap items-center gap-2 font-sans text-[13px] text-white">
              <span className={`h-2 w-2 rounded-full ${finished ? "bg-sky-400" : "animate-pulse bg-emerald-400"}`} />
              <b>{names[run.agent_key] ?? run.agent_key}</b>
              <span className="text-zinc-400">{finished ? `finished · report saves when this pass ends` : `working for ${ago(run.created_at, now)}`}</span>
              {last ? <span className="ml-auto text-zinc-400">last activity {ago(last.at, now)} ago</span> : null}
            </div>
            <div className="flex max-h-72 flex-col-reverse overflow-y-auto">
              <ol className="grid gap-0.5">
                {run.events.length ? run.events.map((e) => (
                  <li key={e.id} className={`flex gap-2 ${e.id === last?.id ? "text-emerald-300" : e.kind === "text" ? "text-zinc-400 italic" : e.kind === "status" ? "text-sky-300" : ""}`}>
                    <span className="w-14 flex-none text-zinc-600">{new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
                    <span>{e.kind === "tool" ? "▸ " : e.kind === "status" ? "● " : "“"}{e.text}{e.kind === "text" ? "”" : ""}</span>
                  </li>
                )) : <li className="text-zinc-500">Preparing… the first activity shows here in a few seconds.</li>}
              </ol>
            </div>
          </div>
        );
      })}
      {children}
    </div>
  );
}
