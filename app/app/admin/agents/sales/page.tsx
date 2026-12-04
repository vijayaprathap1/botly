import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { CalendarClock, FileText, Star, Target, Trophy, Users } from "lucide-react";
import { Card, Empty, Stat } from "@/components/ui";
import { fmtDate, fmtInt } from "@/lib/format";
import { listProspects, listTouches } from "@/lib/sales/store";
import { area, IN_PLAY, isDue, STAGE_LABEL, STAGES, type Stage } from "@/lib/sales/types";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { StageBadge } from "./client";

export default async function SalesOverview() {
  await requireAdmin();
  const db = supabaseAdmin();
  const [prospects, touches] = await Promise.all([listProspects(db), listTouches(db)]);
  const counts = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const p of prospects) counts[p.stage]++;
  const max = Math.max(1, ...STAGES.map((s) => counts[s]));
  const rated = prospects.filter((p) => p.rating !== null);
  const avg = rated.length ? rated.reduce((a, p) => a + (p.rating ?? 0), 0) / rated.length : null;
  const drafts = touches.filter((t) => !t.sent_at);
  const due = prospects.filter((p) => isDue(p.next_action_at) && p.stage !== "paid" && p.stage !== "lost")
    .sort((a, b) => String(a.next_action_at).localeCompare(String(b.next_action_at)));
  const byId = new Map(prospects.map((p) => [p.id, p]));
  const cities = new Set(prospects.map((p) => p.city)).size;

  if (!prospects.length) {
    return (
      <Empty title="No prospects yet" icon={<Users className="h-5 w-5" />}>
        Start on the <Link href="/app/admin/agents/sales/find" className="font-medium text-brand-700 hover:underline">Find</Link> tab: search a city on Google Maps.
      </Empty>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Prospects" value={fmtInt(prospects.length)} hint={`${cities} cit${cities === 1 ? "y" : "ies"}`} icon={<Users className="h-4 w-4" />} />
        <Stat label="Avg Google rating" value={avg ? avg.toFixed(2) : "–"} hint={`${rated.length} rated`} icon={<Star className="h-4 w-4" />} />
        <Stat label="In play" value={fmtInt(IN_PLAY.reduce((a, s) => a + counts[s], 0))} hint="Qualified → trial" icon={<Target className="h-4 w-4" />} />
        <Stat label="Paid" value={fmtInt(counts.paid)} hint={`${counts.lost} lost`} icon={<Trophy className="h-4 w-4" />} />
        <Stat label="Drafts to send" value={fmtInt(drafts.length)} hint="Send by hand, then mark sent" icon={<FileText className="h-4 w-4" />} />
        <Stat label="Due today" value={fmtInt(due.length)} hint="Next actions due or overdue" icon={<CalendarClock className="h-4 w-4" />} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="Pipeline by stage" sub="Click a stage to see those clinics" className="lg:col-span-3">
          <div className="grid gap-1">
            {STAGES.map((s) => (
              <Link key={s} href={`/app/admin/agents/sales/prospects?stage=${s}`} title={`${STAGE_LABEL[s]}: ${counts[s]} (${Math.round((counts[s] / prospects.length) * 100)}% of pipeline)`}
                className="grid grid-cols-[96px_1fr_36px] items-center gap-3 rounded-md px-2 py-1.5 text-[13.5px] hover:bg-zinc-50">
                <span className="text-zinc-600">{STAGE_LABEL[s]}</span>
                <span className="h-3.5">{counts[s] > 0 ? <span className="block h-full rounded-r bg-brand-500" style={{ width: `${Math.max(2, (counts[s] / max) * 100)}%` }} /> : null}</span>
                <span className="num text-right font-medium text-zinc-900">{counts[s]}</span>
              </Link>
            ))}
          </div>
        </Card>

        <Card title="Today" sub="Follow-ups due and drafts waiting for you" className="lg:col-span-2">
          <div className="grid gap-2">
            {!due.length && !drafts.length ? <p className="rounded-lg border border-dashed border-zinc-300 px-4 py-8 text-center text-[13.5px] text-zinc-500">Nothing due today.</p> : null}
            {due.slice(0, 6).map((p) => (
              <Link key={p.id} href={`/app/admin/agents/sales/prospects/${p.id}`} className="flex items-start justify-between gap-3 rounded-lg border border-zinc-200 p-3 hover:bg-zinc-50">
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-medium text-zinc-900">{p.name}</div>
                  <div className="truncate text-[12.5px] text-zinc-500">{p.next_action}</div>
                </div>
                <span className="shrink-0 text-[12px] font-medium text-amber-700">{fmtDate(p.next_action_at)}</span>
              </Link>
            ))}
            {drafts.slice(0, 4).map((t) => (
              <Link key={t.id} href={`/app/admin/agents/sales/pitch?id=${t.prospect_id}`} className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 p-3 hover:bg-zinc-50">
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-medium text-zinc-900">{byId.get(t.prospect_id)?.name ?? "Unknown clinic"}</div>
                  <div className="truncate text-[12.5px] text-zinc-500">{t.channel} draft</div>
                </div>
                <span className="shrink-0 rounded-md bg-amber-50 px-1.5 py-0.5 text-[11.5px] font-medium text-amber-800">Draft</span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <Card title="Recently added" actions={<Link href="/app/admin/agents/sales/prospects" className="text-[13px] font-medium text-brand-700 hover:underline">All prospects →</Link>}>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {prospects.slice(0, 6).map((p) => (
            <Link key={p.id} href={`/app/admin/agents/sales/prospects/${p.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 p-3 hover:bg-zinc-50">
              <div className="min-w-0">
                <div className="truncate text-[13.5px] font-medium text-zinc-900">{p.name}</div>
                <div className="truncate text-[12.5px] text-zinc-500">★ {p.rating?.toFixed(1)} · {fmtInt(p.review_count)} reviews · {area(p.address, p.city) || p.city}</div>
              </div>
              <StageBadge stage={p.stage} />
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}
