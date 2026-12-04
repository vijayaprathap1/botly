import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { Card, Empty, Notice } from "@/components/ui";
import { demoLinks } from "@/lib/sales/demo-link";
import { usableFacts } from "@/lib/sales/pitch";
import { whatsappAllowed } from "@/lib/sales/stages";
import { listProspects, listTouches } from "@/lib/sales/store";
import { area, STAGES } from "@/lib/sales/types";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CreateDemoButton, PitchStudio, StageBadge } from "../client";

export const maxDuration = 300; // Create demo builds in after()

const PITCHABLE = ["qualified", "demo_ready", "pitched", "opened", "replied", "call", "trial"];

export default async function PitchPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  await requireAdmin();
  const db = supabaseAdmin();
  const [all, touches, sp] = await Promise.all([listProspects(db), listTouches(db), searchParams]);
  const list = all.filter((p) => PITCHABLE.includes(p.stage) || p.id === sp.id)
    .sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) || (b.score ?? 0) - (a.score ?? 0));
  const links = await demoLinks(db, list.map((p) => p.demo_site_id));
  const draftsBy = new Map<string, number>();
  for (const t of touches) if (!t.sent_at) draftsBy.set(t.prospect_id, (draftsBy.get(t.prospect_id) ?? 0) + 1);
  const current = list.find((p) => p.id === sp.id) ?? list[0];

  if (!current) {
    return <Empty title="Nobody to pitch yet">Score clinics on the <Link href="/app/admin/agents/sales/qualify" className="font-medium text-brand-700 hover:underline">Qualify</Link> tab; those at 50+ show up here.</Empty>;
  }
  const mine = touches.filter((t) => t.prospect_id === current.id);
  const demo = current.demo_site_id ? links.get(current.demo_site_id) : undefined;

  return (
    <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
      <div className="grid content-start gap-1 rounded-xl border border-zinc-200/80 bg-white p-2 shadow-[var(--shadow-card)] lg:max-h-[75vh] lg:overflow-y-auto">
        {list.map((p) => (
          <Link key={p.id} href={`/app/admin/agents/sales/pitch?id=${p.id}`}
            className={`grid gap-1 rounded-lg px-3 py-2 ${p.id === current.id ? "bg-zinc-100" : "hover:bg-zinc-50"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[13.5px] font-medium text-zinc-900">{p.name}</span>
              {p.score !== null ? <span className="num text-[12px] text-zinc-500">{p.score}</span> : null}
            </div>
            <div className="flex items-center gap-2 text-[12px] text-zinc-500">
              <StageBadge stage={p.stage} />
              <span className="truncate">{area(p.address, p.city)}</span>
              {draftsBy.get(p.id) ? <span className="ml-auto rounded bg-amber-50 px-1.5 text-amber-800">{draftsBy.get(p.id)} draft</span> : null}
            </div>
          </Link>
        ))}
      </div>

      <div className="grid content-start gap-4">
        <Card title={current.name} sub={`★ ${current.rating?.toFixed(1) ?? "–"} · ${current.review_count ?? "–"} reviews · ${current.city}`}
          actions={<Link href={`/app/admin/agents/sales/prospects/${current.id}`} className="text-[13px] font-medium text-brand-700 hover:underline">Prospect page →</Link>}>
          <div className="grid gap-4">
            {demo?.status === "ready" ? (
              <Notice tone="green">Demo ready: <a href={demo.url} target="_blank" rel="noreferrer" className="font-medium underline">{demo.url}</a>. New drafts include this link.</Notice>
            ) : demo ? (
              <Notice tone="amber">The demo is {demo.status === "failed" || demo.status === "expired" ? demo.status : "still building"}. Drafts made now will show a [demo link] placeholder.</Notice>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-zinc-300 p-3">
                <span className="text-[13.5px] text-zinc-600">No demo yet. Pitches land better with a demo built from their own site.</span>
                <CreateDemoButton prospectId={current.id} hasWebsite={Boolean(current.website)} />
              </div>
            )}
            <PitchStudio
              prospect={current}
              facts={usableFacts({ ...current, score_reasons: JSON.stringify(current.score_reasons) })}
              drafts={mine.filter((t) => !t.sent_at)}
              whatsapp={whatsappAllowed(current.stage, mine.map((t) => t.outcome))}
              hasSent={mine.some((t) => t.sent_at)}
            />
          </div>
        </Card>
        <p className="text-[12.5px] text-zinc-500">Botly never sends these. Copy or open the draft, send it yourself, then press “I sent it”.</p>
      </div>
    </div>
  );
}
