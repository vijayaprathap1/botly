import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Globe, MapPin, Phone } from "lucide-react";
import { CopyButton } from "@/components/client";
import { Badge, btn, Card, Notice } from "@/components/ui";
import { fmtDate, fmtDateTime, fmtInt } from "@/lib/format";
import { demoLinkFor } from "@/lib/sales/demo-link";
import { getProspect, listTouches } from "@/lib/sales/store";
import { CHANNEL_LABEL, domain, isHttpUrl, OUTCOME_LABEL, type Outcome, type Reason } from "@/lib/sales/types";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { AutoRefresh } from "@/app/app/admin/demos/new-demo-form";
import { CreateDemoButton, ProspectEditor, StageBadge } from "../../client";

// Create demo copies + trains after the action returns, inside this page's function.
export const maxDuration = 300;

const DEMO_TONE = { ready: "green", copying: "blue", training: "blue", pending: "blue", failed: "red", expired: "gray" } as const;
const DEMO_LABEL = { ready: "Ready", copying: "Copying homepage", training: "Training assistant", pending: "Starting", failed: "Failed", expired: "Expired" } as const;

export default async function ProspectPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const db = supabaseAdmin();
  const p = await getProspect(db, id);
  if (!p) notFound();
  const [touches, demo] = await Promise.all([listTouches(db, p.id), demoLinkFor(db, p.demo_site_id)]);
  const building = demo ? ["pending", "copying", "training"].includes(demo.status) : false;
  const reasons = Object.values(p.score_reasons).filter((r): r is Reason => typeof r === "object" && r !== null && "label" in r && Boolean((r as Reason).found));

  return (
    <div className="grid gap-4">
      <AutoRefresh active={building} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/app/admin/agents/sales/prospects" className="text-[13px] text-zinc-500 hover:text-zinc-900">← Prospects</Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h2 className="text-[19px] font-semibold tracking-[-0.015em] text-zinc-950">{p.name}</h2>
            <StageBadge stage={p.stage} />
            {p.score !== null ? <Badge tone={p.score >= 50 ? "green" : "gray"}>Score {p.score}</Badge> : null}
          </div>
          <p className="mt-0.5 text-[13.5px] text-zinc-500">★ {p.rating?.toFixed(1)} · {fmtInt(p.review_count)} Google reviews · {p.city}</p>
        </div>
        <Link className={btn.primary} href={`/app/admin/agents/sales/pitch?id=${p.id}`}>Open in Pitch</Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Contact" className="lg:col-span-1">
          <div className="grid gap-2.5 text-[13.5px]">
            {p.phone ? <a href={`tel:${p.phone.replace(/\s/g, "")}`} className="flex items-center gap-2.5 hover:text-brand-700"><Phone className="h-4 w-4 text-zinc-400" />{p.phone}</a> : null}
            {isHttpUrl(p.website) ? <a href={p.website} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 hover:text-brand-700"><Globe className="h-4 w-4 text-zinc-400" />{domain(p.website)}<ExternalLink className="h-3 w-3 text-zinc-400" /></a> : null}
            {p.address ? <div className="flex items-start gap-2.5"><MapPin className="mt-0.5 h-4 w-4 flex-none text-zinc-400" /><span>{p.address}{isHttpUrl(p.maps_url) ? <> · <a href={p.maps_url} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">Google Maps</a></> : null}</span></div> : null}
          </div>
        </Card>

        <Card title="Botly demo" sub="Built by Botly's demo builder from this clinic's website" className="lg:col-span-2">
          {!demo ? (
            <div className="grid gap-3">
              <p className="text-[13.5px] text-zinc-600">No demo yet. Creating one copies the homepage and trains an assistant on the site (two to four minutes). It also appears on the Demos page.</p>
              <div><CreateDemoButton prospectId={p.id} hasWebsite={Boolean(p.website)} /></div>
            </div>
          ) : (
            <div className="grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={DEMO_TONE[demo.status]} dot>{DEMO_LABEL[demo.status]}</Badge>
                {building && demo.progress ? <span className="text-[13px] text-brand-700" aria-live="polite">{demo.progress}</span> : null}
                {demo.status === "ready" ? (
                  <span className="ml-auto flex gap-2">
                    <CopyButton text={demo.url} label="Copy link" />
                    <a className={btn.secondary} href={demo.url} target="_blank" rel="noreferrer">Open ↗</a>
                  </span>
                ) : null}
              </div>
              {demo.status === "failed" && demo.error ? <Notice tone="red">{demo.error} Retry it from the <Link href="/app/admin/demos" className="underline">Demos</Link> page.</Notice> : null}
              <dl className="grid grid-cols-3 gap-3 text-[13px]">
                <div><dt className="text-zinc-500">Opened</dt><dd className="font-medium">{fmtInt(demo.views)} time{demo.views === 1 ? "" : "s"}</dd></div>
                <div><dt className="text-zinc-500">First opened</dt><dd className="font-medium">{demo.first_viewed_at ? fmtDateTime(demo.first_viewed_at) : "Not yet"}</dd></div>
                <div><dt className="text-zinc-500">Expires</dt><dd className="font-medium">{fmtDate(demo.expires_at)}</dd></div>
              </dl>
              {demo.views > 0 && !["opened", "replied", "call", "trial", "paid", "lost"].includes(p.stage) ? (
                <Notice tone="green">They opened the demo. Record it on the Follow-ups tab (&quot;Opened demo&quot;) and follow up soon.</Notice>
              ) : null}
              {demo.status === "expired" ? <div><CreateDemoButton prospectId={p.id} hasWebsite={Boolean(p.website)} label="Create a new demo" /></div> : null}
            </div>
          )}
        </Card>
      </div>

      <Card title="Pipeline"><ProspectEditor p={p} /></Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="What we found" sub="From their website and Google listing, with sources">
          {p.score === null ? <p className="text-[13.5px] text-zinc-500">Not scored yet. Use the Qualify tab.</p> : reasons.length === 0 ? <p className="text-[13.5px] text-zinc-500">No website signals found.</p> : (
            <ul className="grid gap-2 text-[13.5px]">
              {reasons.map((r) => (
                <li key={r.label}>
                  <span className="font-medium text-zinc-900">{r.label}</span>
                  {isHttpUrl(r.source) ? <a href={r.source} target="_blank" rel="noreferrer" className="ml-2 text-[12px] text-brand-700 hover:underline">source</a> : null}
                  {r.evidence ? <p className="text-[12.5px] italic text-zinc-500">“{r.evidence}”</p> : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Messages" sub="Drafts and messages you sent by hand">
          {touches.length === 0 ? <p className="text-[13.5px] text-zinc-500">None yet.</p> : (
            <ol className="grid gap-3">
              {touches.map((t) => (
                <li key={t.id} className="rounded-lg border border-zinc-200 p-3">
                  <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-zinc-500">
                    <span className="font-medium text-zinc-900">{CHANNEL_LABEL[t.channel]}</span>
                    {t.sent_at ? <span>Sent {fmtDateTime(t.sent_at)}</span> : <Badge tone="amber">Draft</Badge>}
                    {t.outcome ? <Badge>{OUTCOME_LABEL[t.outcome as Outcome] ?? t.outcome}</Badge> : null}
                  </div>
                  <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-[13px] text-zinc-700">{t.content}</p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}
