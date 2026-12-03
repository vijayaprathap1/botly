"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Copy, ExternalLink, Lock, Mail, Minus, Search, Trash2 } from "lucide-react";
import { Badge, btn, inputClass, Notice, TabLink } from "@/components/ui";
import { checkDraft, type Fact } from "@/lib/sales/pitch";
import {
  area, CHANNEL_LABEL, domain, isDue, isHttpUrl, OUTCOME_LABEL, OUTCOMES, STAGE_LABEL, STAGE_TONE, STAGES,
  type Channel, type Outcome, type Prospect, type Reason, type Stage, type Touch,
} from "@/lib/sales/types";
import {
  cancelRunAction, createDemoAction, createDraftAction, deleteDraftAction, markSentAction, refilterAction, saveDraftAction,
  setOutcomeAction, startFindAction, startQualifyAction, updateProspectAction, type ActionResult,
} from "./actions";

const BASE = "/app/admin/agents/sales";

/** Run a server action with pending state and an inline message. */
function useAct() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "green" | "red"; text: string } | null>(null);
  const run = <T,>(fn: () => Promise<ActionResult<T>>, ok?: string, after?: (data: T | undefined) => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setMsg(ok ? { tone: "green", text: ok } : null);
        after?.(r.data);
      } else setMsg({ tone: "red", text: r.error });
    });
  return { pending, msg, run, clear: () => setMsg(null) };
}

function Msg({ msg }: { msg: { tone: "green" | "red"; text: string } | null }) {
  return msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null;
}

export function StageBadge({ stage }: { stage: Stage }) {
  return <Badge tone={STAGE_TONE[stage]} dot>{STAGE_LABEL[stage]}</Badge>;
}

export function SalesTabs() {
  const path = usePathname();
  const tabs = [
    { href: BASE, label: "Overview", exact: true },
    { href: `${BASE}/prospects`, label: "Prospects" },
    { href: `${BASE}/find`, label: "Find" },
    { href: `${BASE}/qualify`, label: "Qualify" },
    { href: `${BASE}/pitch`, label: "Pitch" },
    { href: `${BASE}/follow-ups`, label: "Follow-ups" },
  ];
  return (
    <nav className="-mx-1 mb-6 flex overflow-x-auto border-b border-zinc-200" aria-label="Sales">
      {tabs.map((t) => (
        <TabLink key={t.href} href={t.href} active={t.exact ? path === t.href : path.startsWith(t.href)}>{t.label}</TabLink>
      ))}
    </nav>
  );
}

/** While something is running: sync Find runs with Apify and refresh the page every few seconds. */
export function RunPoller({ syncIds, active }: { syncIds: string[]; active: boolean }) {
  const router = useRouter();
  const key = syncIds.join(",");
  useEffect(() => {
    if (!active) return;
    let stop = false;
    const tick = async () => {
      for (const id of key ? key.split(",") : []) {
        await fetch(`/api/admin/agents/sales/runs/${id}/sync`, { method: "POST" }).catch(() => null);
      }
      if (!stop) router.refresh();
    };
    void tick();
    const t = window.setInterval(tick, 4000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [active, key, router]);
  return null;
}

export function CancelRunButton({ id }: { id: string }) {
  const a = useAct();
  return (
    <button className={btn.ghost} disabled={a.pending} onClick={() => a.run(() => cancelRunAction(id))}>
      {a.pending ? "Cancelling…" : "Cancel"}
    </button>
  );
}

/* ---------------- Prospects table ---------------- */

type SortKey = "name" | "city" | "stage" | "rating" | "review_count" | "score" | "next_action_at";
const NUMERIC: SortKey[] = ["rating", "review_count", "score"];

export function ProspectTable({ prospects, initialStage }: { prospects: Prospect[]; initialStage: string }) {
  const [q, setQ] = useState("");
  const [stage, setStage] = useState((STAGES as readonly string[]).includes(initialStage) ? initialStage : "");
  const [city, setCity] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "review_count", dir: -1 });
  const cities = useMemo(() => [...new Set(prospects.map((p) => p.city))].sort(), [prospects]);

  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    const list = prospects.filter((p) => (!stage || p.stage === stage) && (!city || p.city === city) &&
      (!n || [p.name, p.address, p.phone, p.website, p.next_action].some((v) => v?.toLowerCase().includes(n))));
    const { key, dir } = sort;
    return list.sort((a, b) => {
      if (key === "stage") return dir * (STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage));
      if (NUMERIC.includes(key)) return dir * (((a[key] as number | null) ?? -Infinity) - ((b[key] as number | null) ?? -Infinity));
      const x = String(a[key] ?? ""), y = String(b[key] ?? "");
      if (!x !== !y) return x ? -1 : 1;
      return dir * x.localeCompare(y);
    });
  }, [prospects, q, stage, city, sort]);

  const Head = ({ k, children, right }: { k: SortKey; children: React.ReactNode; right?: boolean }) => (
    <th className={`px-3 py-2.5 font-medium ${right ? "text-right" : ""}`}>
      <button onClick={() => setSort((s) => (s.key === k ? { key: k, dir: (s.dir * -1) as 1 | -1 } : { key: k, dir: NUMERIC.includes(k) ? -1 : 1 }))}
        className={`inline-flex items-center gap-1 hover:text-zinc-900 ${right ? "flex-row-reverse" : ""}`}>
        {children}
        {sort.key === k ? (sort.dir > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-40" />}
      </button>
    </th>
  );

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, address, phone, website…" className={`${inputClass} pl-9`} />
        </div>
        <select value={stage} onChange={(e) => setStage(e.target.value)} className={`${inputClass} w-auto`} aria-label="Stage">
          <option value="">All stages</option>
          {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
        </select>
        <select value={city} onChange={(e) => setCity(e.target.value)} className={`${inputClass} w-auto`} aria-label="City">
          <option value="">All cities</option>
          {cities.map((c) => <option key={c}>{c}</option>)}
        </select>
        <span className="ml-auto text-[13px] text-zinc-500">{rows.length} of {prospects.length}</span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-zinc-200/80 bg-white shadow-[var(--shadow-card)]">
        <table className="w-full text-[13.5px]">
          <thead className="border-b border-zinc-200 bg-zinc-50/70 text-left text-[12.5px] text-zinc-500">
            <tr>
              <Head k="name">Clinic</Head>
              <Head k="city">City</Head>
              <Head k="stage">Stage</Head>
              <Head k="rating" right>Rating</Head>
              <Head k="review_count" right>Reviews</Head>
              <Head k="score" right>Score</Head>
              <th className="px-3 py-2.5 font-medium">Website</th>
              <Head k="next_action_at">Next action</Head>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-12 text-center text-zinc-500">No prospects match.</td></tr>
            ) : rows.map((p) => (
              <tr key={p.id} className="hover:bg-zinc-50">
                <td className="max-w-72 px-3 py-2.5">
                  <Link href={`${BASE}/prospects/${p.id}`} className="block truncate font-medium text-zinc-900 hover:underline">{p.name}</Link>
                  <div className="truncate text-[12px] text-zinc-500">{area(p.address, p.city) || p.category}</div>
                </td>
                <td className="px-3 py-2.5">{p.city}</td>
                <td className="px-3 py-2.5"><StageBadge stage={p.stage} /></td>
                <td className="num px-3 py-2.5 text-right">{p.rating?.toFixed(1) ?? "–"}</td>
                <td className="num px-3 py-2.5 text-right">{p.review_count?.toLocaleString("en-IN") ?? "–"}</td>
                <td className="num px-3 py-2.5 text-right">{p.score ?? <span className="text-zinc-400">–</span>}</td>
                <td className="max-w-44 px-3 py-2.5">
                  {isHttpUrl(p.website) ? <a href={p.website} target="_blank" rel="noreferrer" className="block truncate text-brand-700 hover:underline">{domain(p.website)}</a> : null}
                </td>
                <td className="max-w-56 px-3 py-2.5">
                  {p.next_action ? (
                    <>
                      <div className="truncate">{p.next_action}</div>
                      {p.next_action_at ? <div className={`text-[12px] ${isDue(p.next_action_at) ? "font-medium text-amber-700" : "text-zinc-500"}`}>{new Date(p.next_action_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</div> : null}
                    </>
                  ) : <span className="text-zinc-400">–</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- Prospect page ---------------- */

const toDateInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function ProspectEditor({ p }: { p: Prospect }) {
  const [stage, setStage] = useState<string>(p.stage);
  const [nextAction, setNextAction] = useState(p.next_action ?? "");
  const [nextAt, setNextAt] = useState(toDateInput(p.next_action_at));
  const a = useAct();
  const dirty = stage !== p.stage || nextAction !== (p.next_action ?? "") || nextAt !== toDateInput(p.next_action_at);
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      a.run(() => updateProspectAction(p.id, { stage, next_action: nextAction, next_action_at: nextAt ? new Date(`${nextAt}T09:00:00`).toISOString() : null }), "Saved");
    }}>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="grid gap-1.5 text-[13px] font-medium text-zinc-800">Stage
          <select value={stage} onChange={(e) => setStage(e.target.value)} className={inputClass}>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5 text-[13px] font-medium text-zinc-800 sm:col-span-2">Next action
          <input value={nextAction} onChange={(e) => setNextAction(e.target.value)} placeholder="e.g. Visit clinic, call reception after 6pm" className={inputClass} />
        </label>
        <label className="grid gap-1.5 text-[13px] font-medium text-zinc-800">Due date
          <input type="date" value={nextAt} onChange={(e) => setNextAt(e.target.value)} className={inputClass} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" className={btn.primary} disabled={!dirty || a.pending}>{a.pending ? "Saving…" : "Save changes"}</button>
        <Msg msg={a.msg} />
      </div>
    </form>
  );
}

export function CreateDemoButton({ prospectId, hasWebsite, label = "Create demo" }: { prospectId: string; hasWebsite: boolean; label?: string }) {
  const a = useAct();
  return (
    <div className="grid gap-2">
      <button className={btn.brand} disabled={!hasWebsite || a.pending} onClick={() => a.run(() => createDemoAction(prospectId), "Demo started. It takes two to four minutes.")}>
        {a.pending ? "Starting…" : label}
      </button>
      <Msg msg={a.msg} />
    </div>
  );
}

/* ---------------- Find ---------------- */

export function FindForm({ hasToken, hardMax, confirmAbove, costPerPlace, left, busy }: {
  hasToken: boolean; hardMax: number; confirmAbove: number; costPerPlace: number; left: number; busy: boolean;
}) {
  const [city, setCity] = useState("");
  const [max, setMax] = useState(100);
  const [confirmed, setConfirmed] = useState(false);
  const a = useAct();
  const cost = max * costPerPlace;
  const needsConfirm = max > confirmAbove;
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); a.run(() => startFindAction({ city, max, confirmed }), "Search started."); }}>
      {!hasToken ? <Notice tone="amber"><b>APIFY_TOKEN</b> is not set, so new searches can&apos;t run. Add it in your hosting settings and redeploy. Re-filtering saved runs still works.</Notice> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-[13px] font-medium text-zinc-800">Country
          <input value="India" disabled className={inputClass} />
        </label>
        <label className="grid gap-1.5 text-[13px] font-medium text-zinc-800">City
          <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Chennai" className={inputClass} required minLength={2} list="sales-cities" />
          <datalist id="sales-cities">{["Chennai", "Pondicherry", "Coimbatore", "Madurai", "Tiruchirappalli", "Salem", "Bengaluru", "Hyderabad", "Kochi"].map((c) => <option key={c} value={c} />)}</datalist>
        </label>
      </div>
      <label className="grid gap-2 text-[13px] font-medium text-zinc-800">
        <span className="flex items-center justify-between">Max places to scrape <span className="num text-zinc-900">{max}</span></span>
        <input type="range" min={10} max={hardMax} step={10} value={max} onChange={(e) => setMax(Number(e.target.value))} className="accent-brand-600" />
        <span className="flex justify-between text-[12px] font-normal text-zinc-500"><span>10</span><span>Cap {hardMax} per run</span></span>
      </label>
      <div className="rounded-lg bg-zinc-50 px-3.5 py-2.5 text-[13.5px]">
        Estimated cost <b className="num">${cost.toFixed(2)}</b> <span className="text-zinc-500">· ${costPerPlace}/place · ${left.toFixed(2)} of free monthly credit left (est.)</span>
      </div>
      {needsConfirm ? (
        <label className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[13.5px] text-amber-900">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1 accent-amber-600" />
          <span>I confirm spending about <b>${cost.toFixed(2)}</b> of Apify credit on {max} places.</span>
        </label>
      ) : null}
      <div className="flex items-center gap-3">
        <button type="submit" className={btn.primary} disabled={!hasToken || busy || a.pending || city.trim().length < 2 || (needsConfirm && !confirmed)}>
          {a.pending ? "Starting…" : "Run search"}
        </button>
        <Msg msg={a.msg} />
      </div>
    </form>
  );
}

export function RefilterButton({ runId, disabled }: { runId: string; disabled: boolean }) {
  const a = useAct();
  return (
    <div className="flex items-center gap-2">
      {a.msg?.tone === "red" ? <span className="text-[12px] text-red-700">{a.msg.text}</span> : null}
      <button className={btn.secondary} disabled={disabled || a.pending} onClick={() => a.run(() => refilterAction(runId))}>
        {a.pending ? "Re-filtering…" : "Re-filter (free)"}
      </button>
    </div>
  );
}

/* ---------------- Qualify ---------------- */

const SHORT: Record<string, string> = {
  implants: "Implants", aligners: "Aligners", smile_design: "Smile", multiple_branches: "Branches",
  open_evenings: "Evenings", tamil_or_hindi: "Tamil/Hindi", no_chat_widget: "No widget",
};

export function QualifyTable({ prospects, signals, minScore, busy }: {
  prospects: Prospect[]; signals: { key: string; label: string; points: number }[]; minScore: number; busy: boolean;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const a = useAct();
  const rows = useMemo(() => [...prospects].sort((x, y) => (y.score ?? -1) - (x.score ?? -1) || (y.review_count ?? 0) - (x.review_count ?? 0)), [prospects]);
  const unscored = prospects.filter((p) => p.score === null).map((p) => p.id);
  const all = rows.length > 0 && rows.every((p) => selected.has(p.id));
  const start = (ids: string[]) => a.run(() => startQualifyAction(ids), "Scoring started.", () => setSelected(new Set()));

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button className={btn.primary} disabled={busy || a.pending || !unscored.length} onClick={() => start(unscored)}>Score all not yet scored ({unscored.length})</button>
        <button className={btn.secondary} disabled={busy || a.pending || !selected.size} onClick={() => start([...selected])}>Re-score selected ({selected.size})</button>
        <span className="ml-auto text-[13px] text-zinc-500">{prospects.filter((p) => (p.score ?? 0) >= minScore).length} of {prospects.length} at or above {minScore}</span>
      </div>
      <Msg msg={a.msg} />
      <div className="overflow-x-auto rounded-xl border border-zinc-200/80 bg-white shadow-[var(--shadow-card)]">
        <table className="w-full text-[13.5px]">
          <thead className="border-b border-zinc-200 bg-zinc-50/70 text-left text-[12.5px] text-zinc-500">
            <tr>
              <th className="w-10 px-3 py-2.5"><input type="checkbox" checked={all} aria-label="Select all" onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((p) => p.id)) : new Set())} /></th>
              <th className="px-3 py-2.5 font-medium">Clinic</th>
              <th className="px-3 py-2.5 font-medium">Stage</th>
              <th className="px-3 py-2.5 text-center font-medium">Score</th>
              {signals.map((s) => <th key={s.key} className="px-2 py-2.5 text-center text-[12px] font-medium" title={`${s.label} · +${s.points}`}>{SHORT[s.key] ?? s.key}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.map((p) => {
              const r = p.score_reasons as Record<string, Reason | string | undefined>;
              const siteError = typeof r.site_error === "string" ? r.site_error : null;
              const isOpen = open === p.id;
              return [
                <tr key={p.id} className="cursor-pointer hover:bg-zinc-50" onClick={() => setOpen(isOpen ? null : p.id)}>
                  <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={selected.has(p.id)} aria-label={`Select ${p.name}`}
                      onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(p.id); else n.delete(p.id); return n; })} />
                  </td>
                  <td className="max-w-72 px-3 py-2.5">
                    <div className="truncate font-medium text-zinc-900">{p.name}</div>
                    <div className="truncate text-[12px] text-zinc-500">{[area(p.address, p.city), domain(p.website)].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="px-3 py-2.5"><StageBadge stage={p.stage} /></td>
                  <td className="px-3 py-2.5 text-center">
                    {p.score === null ? <span className="text-[12px] text-zinc-400">Not scored</span>
                      : <span className={`num inline-flex min-w-9 justify-center rounded-md px-1.5 py-0.5 font-semibold ${p.score >= minScore ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-600"}`}>{p.score}</span>}
                    {siteError ? <div className="text-[11px] text-amber-700">site unreachable</div> : null}
                  </td>
                  {signals.map((s) => {
                    const f = r[s.key] as Reason | undefined;
                    return <td key={s.key} className="px-2 py-2.5 text-center">{!f ? <span className="text-zinc-300">·</span> : f.found ? <Check className="mx-auto h-4 w-4 text-emerald-600" aria-label="Found" /> : <Minus className="mx-auto h-4 w-4 text-zinc-300" aria-label="Not found" />}</td>;
                  })}
                </tr>,
                isOpen ? (
                  <tr key={`${p.id}-d`} className="bg-zinc-50/60">
                    <td />
                    <td colSpan={3 + signals.length} className="px-3 py-4">
                      {p.score === null ? <p className="text-zinc-500">Not scored yet.</p> : (
                        <div className="grid gap-2.5 md:grid-cols-2">
                          {siteError ? <div className="md:col-span-2"><Notice tone="amber">{siteError}. Scored from the Google listing only.</Notice></div> : null}
                          {signals.map((s) => {
                            const f = r[s.key] as Reason | undefined;
                            if (!f) return null;
                            return (
                              <div key={s.key} className={`rounded-lg border border-zinc-200 bg-white p-3 ${f.found ? "" : "opacity-70"}`}>
                                <div className="flex justify-between font-medium text-zinc-900"><span>{s.label}</span><span className="text-zinc-500">+{f.points ?? 0}</span></div>
                                {f.evidence ? <p className="mt-1 text-[12.5px] italic text-zinc-600">“{f.evidence}”</p> : null}
                                {isHttpUrl(f.source) ? <a href={f.source} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[12px] text-brand-700 hover:underline">{f.source.replace(/^https?:\/\//, "").slice(0, 60)} <ExternalLink className="h-3 w-3" /></a> : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  </tr>
                ) : null,
              ];
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- Pitch ---------------- */

function mailtoFor(content: string): string {
  const m = /^Subject:\s*(.*)\n+/i.exec(content);
  return `mailto:?subject=${encodeURIComponent(m?.[1] ?? "")}&body=${encodeURIComponent(m ? content.slice(m[0].length) : content)}`;
}

function DraftCard({ t }: { t: Touch }) {
  const [text, setText] = useState(t.content);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const a = useAct();
  useEffect(() => setText(t.content), [t.content]);
  const check = checkDraft(text);
  const dirty = text !== t.content;
  return (
    <div className="grid gap-3 rounded-xl border border-zinc-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13.5px]">
          <span className="font-medium text-zinc-900">{CHANNEL_LABEL[t.channel]}</span>
          <Badge tone="amber">Draft</Badge>
        </div>
        {confirmDelete ? (
          <div className="flex items-center gap-1 text-[12.5px] text-zinc-600">
            Delete this draft?
            <button className={`${btn.ghost} text-red-700`} onClick={() => a.run(() => deleteDraftAction(t.id))}>Delete</button>
            <button className={btn.ghost} onClick={() => setConfirmDelete(false)}>Keep</button>
          </div>
        ) : <button className={btn.ghost} aria-label="Delete draft" onClick={() => setConfirmDelete(true)}><Trash2 className="h-4 w-4" /></button>}
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} className={`${inputClass} min-h-56 leading-relaxed`} />
      {check.errors.map((e) => <Notice key={e} tone="red">{e}</Notice>)}
      {check.warnings.map((w) => <Notice key={w} tone="amber">{w}</Notice>)}
      <div className="flex flex-wrap items-center gap-2">
        <button className={btn.secondary} disabled={!dirty || a.pending || check.errors.length > 0} onClick={() => a.run(() => saveDraftAction(t.id, text), "Saved")}>Save edits</button>
        <button className={btn.secondary} onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          <Copy className="h-4 w-4" /> {copied ? "Copied" : "Copy"}
        </button>
        {t.channel === "email" ? <a className={btn.secondary} href={mailtoFor(text)}><Mail className="h-4 w-4" /> Open in email app</a> : null}
        <button className={`${btn.primary} ml-auto`} disabled={a.pending || dirty || check.errors.length > 0} title={dirty ? "Save your edits first" : "Record that you sent this yourself"}
          onClick={() => a.run(() => markSentAction(t.id), "Marked as sent. Follow-up scheduled in 3 days.")}>
          <Check className="h-4 w-4" /> I sent it: mark as sent
        </button>
      </div>
      <Msg msg={a.msg} />
    </div>
  );
}

const PITCH_CHANNELS: Channel[] = ["email", "instagram", "call", "visit", "whatsapp"];

export function PitchStudio({ prospect, facts, drafts, whatsapp, hasSent }: { prospect: Prospect; facts: Fact[]; drafts: Touch[]; whatsapp: boolean; hasSent: boolean }) {
  const [channel, setChannel] = useState<Channel>("email");
  const [kind, setKind] = useState<"first" | "followup">(hasSent ? "followup" : "first");
  const a = useAct();
  const pill = (on: boolean) => `${on ? "bg-zinc-900 text-white" : "border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"} inline-flex h-8 items-center gap-1 rounded-lg px-3 text-[13px] font-medium transition disabled:opacity-40`;
  return (
    <div className="grid gap-4">
      <div>
        <h3 className="mb-2 text-[13px] font-semibold text-zinc-900">Facts a draft may use</h3>
        {facts.length === 0 ? <p className="text-[13.5px] text-zinc-500">No sourced facts yet. Score this clinic on the Qualify tab first.</p> : (
          <ul className="flex flex-wrap gap-2">
            {facts.map((f) => (
              <li key={f.key} className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[12.5px]">
                {f.text} {isHttpUrl(f.source) ? <a href={f.source} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">source</a> : <span className="text-zinc-500">(Google listing)</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid gap-3 rounded-xl bg-zinc-50 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-16 text-[13px] text-zinc-500">Channel</span>
          {PITCH_CHANNELS.map((c) => {
            const locked = c === "whatsapp" && !whatsapp;
            return <button key={c} className={pill(channel === c)} disabled={locked} title={locked ? "Locked until the clinic replies or opts in" : undefined} onClick={() => setChannel(c)}>{locked ? <Lock className="h-3 w-3" /> : null}{CHANNEL_LABEL[c]}</button>;
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-16 text-[13px] text-zinc-500">Type</span>
          <button className={pill(kind === "first")} onClick={() => setKind("first")}>First pitch</button>
          <button className={pill(kind === "followup")} onClick={() => setKind("followup")}>Follow-up</button>
          <button className={`${btn.brand} ml-auto`} disabled={a.pending} onClick={() => a.run(() => createDraftAction(prospect.id, channel, kind), "Draft created below. Review it before sending.")}>
            {a.pending ? "Creating…" : "Create draft"}
          </button>
        </div>
        <Msg msg={a.msg} />
      </div>
      {drafts.map((t) => <DraftCard key={t.id} t={t} />)}
    </div>
  );
}

/* ---------------- Follow-ups ---------------- */

const OUTCOME_HINT: Record<Outcome, string> = { no_reply: "Follow up in 4 days", opened_demo: "Stage → Opened", replied: "Stage → Replied", not_interested: "Stage → Lost" };

export function OutcomeButtons({ touchId }: { touchId: string }) {
  const a = useAct();
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5">
        {OUTCOMES.map((o) => (
          <button key={o} title={OUTCOME_HINT[o]} disabled={a.pending} onClick={() => a.run(() => setOutcomeAction(touchId, o))}
            className={o === "replied" ? `${btn.secondary} border-emerald-200 text-emerald-700 hover:bg-emerald-50` : o === "not_interested" ? btn.ghost : btn.secondary}>
            {OUTCOME_LABEL[o]}
          </button>
        ))}
      </div>
      <Msg msg={a.msg} />
    </div>
  );
}

export function DueButtons({ prospectId }: { prospectId: string }) {
  const a = useAct();
  const snooze = () => { const t = new Date(); t.setDate(t.getDate() + 2); t.setHours(9, 0, 0, 0); return t.toISOString(); };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Link className={btn.primary} href={`${BASE}/pitch?id=${prospectId}`}>Draft follow-up</Link>
      <button className={btn.secondary} disabled={a.pending} onClick={() => a.run(() => updateProspectAction(prospectId, { next_action_at: snooze() }))}>Snooze 2 days</button>
      <button className={btn.ghost} disabled={a.pending} onClick={() => a.run(() => updateProspectAction(prospectId, { next_action: null, next_action_at: null }))}>Done</button>
      {a.msg?.tone === "red" ? <span className="text-[12px] text-red-700">{a.msg.text}</span> : null}
    </div>
  );
}
