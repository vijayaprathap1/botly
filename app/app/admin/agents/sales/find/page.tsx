import { requireAdmin } from "@/lib/auth";
import { Card, Empty, Notice } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { apifyConfigured, CONFIRM_ABOVE, COST_PER_PLACE_USD, HARD_MAX, MONTHLY_FREE_USD } from "@/lib/sales/find";
import { listRuns, spendThisMonth } from "@/lib/sales/store";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CancelRunButton, FindForm, RefilterButton, RunPoller } from "../client";

export const maxDuration = 60;

const TONE = { running: "text-brand-700", saving: "text-brand-700", done: "text-emerald-700", failed: "text-red-700", cancelled: "text-zinc-500" } as const;

export default async function FindPage() {
  await requireAdmin();
  const db = supabaseAdmin();
  const [runs, spent] = await Promise.all([listRuns(db, "find"), spendThisMonth(db)]);
  const active = runs.filter((r) => r.status === "running" || r.status === "saving");
  const left = Math.max(0, MONTHLY_FREE_USD - spent);

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <RunPoller syncIds={active.map((r) => r.id)} active={active.length > 0} />
      <div className="grid content-start gap-4 lg:col-span-2">
        <Card title="Search Google Maps" sub="Dental clinics in one Indian city. Keeps rating ≥ 4.3, ≥ 100 reviews and an own website (no Practo, Justdial, social pages or short links).">
          <FindForm hasToken={apifyConfigured()} hardMax={HARD_MAX} confirmAbove={CONFIRM_ABOVE} costPerPlace={COST_PER_PLACE_USD} left={left} busy={active.length > 0} />
        </Card>
        <Notice tone="blue">Spent this month (estimated): <b>${spent.toFixed(2)}</b> of ${MONTHLY_FREE_USD} free Apify credit. Reviewer data and lead enrichment are always off.</Notice>
      </div>

      <div className="grid content-start gap-3 lg:col-span-3">
        {runs.length === 0 ? <Empty title="No searches yet">Run your first search on the left.</Empty> : runs.map((r) => {
          const res = (r.result ?? {}) as { scraped?: number; kept?: number; inserted?: number; updated?: number; rejected?: Record<string, number>; prospects?: { name: string; rating: number | null; reviews: number | null; website: string | null }[] };
          const live = r.status === "running" || r.status === "saving";
          return (
            <Card key={r.id} title={r.label} sub={fmtDateTime(r.created_at)} actions={
              <div className="flex items-center gap-2">
                <span className={`text-[13px] font-medium capitalize ${TONE[r.status]}`}>{r.status === "saving" ? "Saving…" : r.status}</span>
                {live ? <CancelRunButton id={r.id} /> : r.status === "done" && r.places ? <RefilterButton runId={r.id} disabled={active.length > 0} /> : null}
              </div>
            }>
              <div className="grid gap-2 text-[13.5px]">
                {live ? (
                  <div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100"><div className="h-full bg-brand-500 transition-all" style={{ width: `${r.progress_total ? Math.min(100, (r.progress_done / r.progress_total) * 100) : 5}%` }} /></div>
                    <p className="mt-1.5 text-[12.5px] text-zinc-500">{r.progress_done} places scraped so far. Usually 1–5 minutes; you can leave this page.</p>
                  </div>
                ) : null}
                {r.error ? <Notice tone="red">{r.error}</Notice> : null}
                {r.status === "done" ? (
                  <>
                    <p className="text-zinc-700"><b>{res.scraped ?? 0}</b> scraped · <b>{res.kept ?? 0}</b> kept · {res.inserted ?? 0} new · {res.updated ?? 0} refreshed · cost ${r.cost_usd.toFixed(2)}</p>
                    {res.rejected && Object.keys(res.rejected).length ? (
                      <p className="text-[12.5px] text-zinc-500">Rejected: {Object.entries(res.rejected).map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
                    ) : null}
                    {res.prospects?.length ? (
                      <details className="text-[13px]">
                        <summary className="cursor-pointer text-brand-700">Show kept clinics</summary>
                        <ul className="mt-2 grid gap-1">
                          {res.prospects.map((p, i) => <li key={i} className="flex justify-between gap-3"><span className="truncate">{p.name}</span><span className="num shrink-0 text-zinc-500">★ {p.rating ?? "–"} · {p.reviews ?? "–"}</span></li>)}
                        </ul>
                      </details>
                    ) : null}
                  </>
                ) : null}
                {r.log.length && !live ? <p className="text-[12px] text-zinc-400">{r.log[r.log.length - 1]}</p> : null}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
