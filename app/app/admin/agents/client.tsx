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
