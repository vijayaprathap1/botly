import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { Card, Empty } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { demoLinks } from "@/lib/sales/demo-link";
import { listProspects, listTouches } from "@/lib/sales/store";
import { CHANNEL_LABEL, isDue } from "@/lib/sales/types";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { DueButtons, OutcomeButtons, StageBadge } from "../client";

export default async function FollowUpsPage() {
  await requireAdmin();
  const db = supabaseAdmin();
  const [prospects, touches] = await Promise.all([listProspects(db), listTouches(db)]);
  const byId = new Map(prospects.map((p) => [p.id, p]));
  const links = await demoLinks(db, prospects.map((p) => p.demo_site_id));
  const due = prospects.filter((p) => isDue(p.next_action_at) && p.stage !== "paid" && p.stage !== "lost")
    .sort((a, b) => String(a.next_action_at).localeCompare(String(b.next_action_at)));
  const awaiting = touches.filter((t) => t.sent_at && !t.outcome && byId.get(t.prospect_id)?.stage !== "lost");
  const history = touches.filter((t) => t.sent_at && t.outcome).slice(0, 15);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={`Due today (${due.length})`} sub="Next actions due today or overdue">
        {!due.length ? <p className="text-[13.5px] text-zinc-500">Nothing due. Nice.</p> : (
          <ul className="grid gap-3">
            {due.map((p) => (
              <li key={p.id} className="grid gap-2 rounded-lg border border-zinc-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/app/admin/agents/sales/prospects/${p.id}`} className="font-medium text-zinc-900 hover:underline">{p.name}</Link>
                  <StageBadge stage={p.stage} />
                </div>
                <p className="text-[13px] text-zinc-600">{p.next_action ?? "Follow up"} · <span className="font-medium text-amber-700">{fmtDate(p.next_action_at)}</span></p>
                <DueButtons prospectId={p.id} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={`Waiting for a reply (${awaiting.length})`} sub="Sent by hand; record what happened">
        {!awaiting.length ? <Empty title="No sent messages waiting" /> : (
          <ul className="grid gap-3">
            {awaiting.map((t) => {
              const p = byId.get(t.prospect_id);
              const demo = p?.demo_site_id ? links.get(p.demo_site_id) : undefined;
              const openedAfter = demo?.last_viewed_at && t.sent_at && demo.last_viewed_at > t.sent_at;
              return (
                <li key={t.id} className="grid gap-2 rounded-lg border border-zinc-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/app/admin/agents/sales/prospects/${t.prospect_id}`} className="font-medium text-zinc-900 hover:underline">{p?.name ?? "Unknown clinic"}</Link>
                    <span className="text-[12.5px] text-zinc-500">{CHANNEL_LABEL[t.channel]} · sent {fmtDateTime(t.sent_at)}</span>
                  </div>
                  {openedAfter ? <p className="text-[12.5px] font-medium text-emerald-700">Demo opened {demo!.views} time{demo!.views === 1 ? "" : "s"} (last {fmtDateTime(demo!.last_viewed_at)}).</p> : null}
                  <OutcomeButtons touchId={t.id} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {history.length ? (
        <Card title="Recent outcomes" className="lg:col-span-2">
          <ul className="divide-y divide-zinc-100 text-[13.5px]">
            {history.map((t) => (
              <li key={t.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{byId.get(t.prospect_id)?.name ?? "Unknown"} · {CHANNEL_LABEL[t.channel]}</span>
                <span className="text-zinc-500">{t.outcome?.replace("_", " ")} · {fmtDate(t.sent_at)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
