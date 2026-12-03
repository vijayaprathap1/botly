import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Card, Empty, Notice, PageHeader } from "@/components/ui";
import { agentByKey } from "@/lib/agents";
import type { AgentApproval } from "@/lib/agent-ops/store";
import { requireAdmin } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ApprovalActions } from "../client";

export const metadata: Metadata = { title: "Agent approvals" };

const TYPE_LABEL: Record<AgentApproval["action_type"], string> = {
  kb_answer: "Knowledge answer",
  message_draft: "Message draft",
  github_issue: "GitHub issue",
  note: "Note",
};

/** The text the founder reviews (and may edit) for each kind of action. */
function mainText(a: AgentApproval): string {
  const p = a.payload as Record<string, string | undefined>;
  if (a.action_type === "kb_answer") return p.answer ?? "";
  return p.body ?? "";
}

function Context({ a, orgs, bots }: { a: AgentApproval; orgs: Map<string, string>; bots: Map<string, string> }) {
  const p = a.payload as Record<string, string | number | undefined>;
  if (a.action_type === "kb_answer")
    return (
      <div className="grid gap-1 text-[12.5px] text-zinc-600">
        <p><b>Assistant:</b> {bots.get(String(p.bot_id)) ?? p.bot_id} · <Link className="underline" href={`/app/bots/${p.bot_id}/unanswered`}>open its inbox</Link></p>
        <p><b>Question:</b> {p.question}</p>
        <p><b>Source the agent cited:</b> {p.source}</p>
      </div>
    );
  if (a.action_type === "message_draft")
    return (
      <p className="text-[12.5px] text-zinc-600">
        <b>To:</b> {orgs.get(String(p.org_id)) ?? p.org_id} · {p.channel}{p.trial_day !== undefined ? ` · trial day ${p.trial_day}` : ""}
        {p.subject ? <> · <b>Subject:</b> {p.subject}</> : null}
      </p>
    );
  return null;
}

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireAdmin();
  const { show } = await searchParams;
  const db = supabaseAdmin();
  const statuses = show === "history" ? ["done", "rejected", "failed"] : ["pending", "approved"];
  const { data, error } = await db.from("agent_approvals").select("*").in("status", statuses).order("created_at", { ascending: false }).limit(100);
  const items = (data ?? []) as AgentApproval[];
  const orgIds = [...new Set(items.map((a) => (a.payload as { org_id?: string }).org_id).filter(Boolean))] as string[];
  const botIds = [...new Set(items.map((a) => (a.payload as { bot_id?: string }).bot_id).filter(Boolean))] as string[];
  const [{ data: orgRows }, { data: botRows }] = await Promise.all([
    orgIds.length ? db.from("organizations").select("id, name, billing_email").in("id", orgIds) : Promise.resolve({ data: [] as { id: string; name: string; billing_email: string | null }[] }),
    botIds.length ? db.from("bots").select("id, name").in("id", botIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const orgs = new Map((orgRows ?? []).map((o) => [o.id, o.billing_email ? `${o.name} <${o.billing_email}>` : o.name]));
  const bots = new Map((botRows ?? []).map((b) => [b.id, b.name]));

  return (
    <div className="grid gap-4">
      <Link href="/app/admin/agents" className="text-[13px] text-zinc-500 hover:text-zinc-900">← Agents</Link>
      <PageHeader
        title="Approvals"
        sub="Everything an agent wants to change or send waits here. Approve adds a knowledge answer or opens a GitHub issue. Message drafts are never sent by Botly: copy, send it yourself, then press “I sent it”."
        actions={
          <div className="flex gap-3 text-[13px]">
            <Link className={show === "history" ? "text-zinc-500" : "font-semibold"} href="/app/admin/agents/approvals">Waiting</Link>
            <Link className={show === "history" ? "font-semibold" : "text-zinc-500"} href="/app/admin/agents/approvals?show=history">History</Link>
          </div>
        }
      />
      {error ? <Notice tone="red">Run <code className="font-mono text-[12px]">supabase/migrations/0019_agents.sql</code> first.</Notice> : null}
      {!error && !items.length ? <Empty title={show === "history" ? "No history yet" : "Nothing waiting"}>Agents put proposed actions here after each run.</Empty> : null}
      {items.map((a) => (
        <Card
          key={a.id}
          title={a.title}
          sub={<>{agentByKey(a.agent_key)?.name ?? a.agent_key} · {fmtDateTime(a.created_at)}</>}
          actions={<div className="flex gap-2"><Badge tone="gray">{TYPE_LABEL[a.action_type]}</Badge><Badge tone={a.status === "failed" ? "red" : a.status === "pending" ? "amber" : "green"}>{a.status}</Badge></div>}
        >
          <div className="grid gap-3">
            <Context a={a} orgs={orgs} bots={bots} />
            <ApprovalActions id={a.id} type={a.action_type} status={a.status} body={mainText(a)} />
            {a.result ? <p className="text-[12.5px] text-zinc-500">{a.result.startsWith("https://") ? <a className="underline" href={a.result} target="_blank" rel="noreferrer">{a.result}</a> : a.result}</p> : null}
          </div>
        </Card>
      ))}
    </div>
  );
}
