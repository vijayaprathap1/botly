import { requireAdmin } from "@/lib/auth";
import { Card, Notice } from "@/components/ui";
import { QUALIFY_MIN_SCORE, SIGNALS } from "@/lib/sales/qualify";
import { QUALIFY_BATCH } from "@/lib/sales/runs";
import { listProspects, listRuns } from "@/lib/sales/store";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CancelRunButton, QualifyTable, RunPoller } from "../client";

// Scoring runs in after() inside this page's function.
export const maxDuration = 300;

export default async function QualifyPage() {
  await requireAdmin();
  const db = supabaseAdmin();
  const [prospects, runs] = await Promise.all([listProspects(db), listRuns(db, "qualify", 1)]);
  const last = runs[0];
  const live = last && (last.status === "running" || last.status === "saving");
  const signals = [
    ...SIGNALS.map((s) => ({ key: s.key, label: s.label, points: s.points })),
    { key: "no_chat_widget", label: "No chat widget on the site", points: 10 },
  ];
  const open = prospects.filter((p) => p.stage !== "lost" && p.stage !== "paid");

  return (
    <div className="grid gap-4">
      <RunPoller syncIds={[]} active={Boolean(live)} />
      <Notice tone="blue">
        Score = Google rating and reviews (up to 40) + signals read from the clinic&apos;s own website, each saved with a quote and its page.
        Clinics at {QUALIFY_MIN_SCORE}+ move to <b>Qualified</b>. Up to {QUALIFY_BATCH} clinics per run.
      </Notice>
      {last ? (
        <Card title={last.label} actions={live ? <CancelRunButton id={last.id} /> : <span className="text-[13px] capitalize text-zinc-500">{last.status}</span>}>
          <div className="grid gap-2 text-[13.5px]">
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100"><div className="h-full bg-brand-500 transition-all" style={{ width: `${last.progress_total ? (last.progress_done / last.progress_total) * 100 : 0}%` }} /></div>
            <p className="text-zinc-600">{last.progress_done} of {last.progress_total} scored{live ? " · reading websites…" : ""}</p>
            {last.error ? <Notice tone="red">{last.error}</Notice> : null}
            {last.log.length ? <p className="truncate text-[12px] text-zinc-400">{last.log[last.log.length - 1]}</p> : null}
          </div>
        </Card>
      ) : null}
      <QualifyTable prospects={open} signals={signals} minScore={QUALIFY_MIN_SCORE} busy={Boolean(live)} />
    </div>
  );
}
