import { safeFetch } from '@/lib/demo/url-guard';

// Qualify: score a prospect from its OWN website and Google listing. Rule-based, no LLM.
// Pages are read with safeFetch (lib/demo/url-guard): public addresses only, size and time limits.
// Every finding keeps the page it came from and a short quote, so a pitch line can cite it (CLAUDE.md rule 3).
// Only the clinic's public website is read. No reviewer data, no enrichment services (rule 5).

export const QUALIFY_MIN_SCORE = 50; // at or above: stage found -> qualified

export interface Finding { found: boolean; evidence?: string; source?: string }

export interface SignalDef { key: SignalKey; label: string; points: number; pattern: RegExp }

export type SignalKey =
  | 'implants' | 'aligners' | 'smile_design' | 'multiple_branches' | 'open_evenings' | 'tamil_or_hindi' | 'no_chat_widget';

export const SIGNALS: SignalDef[] = [
  { key: 'implants', label: 'Offers dental implants', points: 10, pattern: /\b(dental\s+)?implants?\b/i },
  { key: 'aligners', label: 'Offers clear aligners', points: 10, pattern: /\b(clear\s+aligners?|aligners?|invisalign)\b/i },
  { key: 'smile_design', label: 'Smile design / makeover', points: 5, pattern: /\b(smile\s+(design(ing)?|makeover)|veneers?)\b/i },
  { key: 'multiple_branches', label: 'Multiple branches', points: 10, pattern: /\b(our\s+branches|branches|our\s+(clinics|centres|centers|locations)|\d+\s+(clinics|branches|centres|centers))\b/i },
  { key: 'open_evenings', label: 'Open in the evening', points: 10, pattern: /\b(?:1[01]|[7-9])(?::[0-5]\d)?\s*(?:pm|p\.m\.)/i },
  { key: 'tamil_or_hindi', label: 'Tamil or Hindi content', points: 5, pattern: /[\u0B80-\u0BFF\u0900-\u097F]{3,}/ },
];
const NO_WIDGET_POINTS = 10;

/** Script/embed markers of live-chat or chatbot widgets. If present, they already have a chat widget. */
const CHAT_WIDGETS: [string, RegExp][] = [
  ['Tawk.to', /tawk\.to/i], ['Crisp', /client\.crisp\.chat/i], ['Intercom', /widget\.intercom\.io|intercomcdn/i],
  ['Zendesk chat', /zopim|static\.zdassets\.com/i], ['LiveChat', /livechatinc\.com/i], ['Freshchat', /wchat\.freshchat|freshchat/i],
  ['Tidio', /tidio(chat)?\.co/i], ['HubSpot chat', /js\.usemessages\.com/i], ['Drift', /js\.driftt\.com/i],
  ['Wati', /wati\.io/i], ['Interakt', /interakt\.(ai|shop)/i], ['Gallabox', /gallabox/i], ['Landbot', /landbot\.io/i],
  ['BotPenguin', /botpenguin/i], ['Chatbase', /chatbase\.co/i], ['Kommunicate', /kommunicate\.io/i],
];

export interface Page { url: string; html: string }

/** Visible text of an HTML page (scripts, styles and tags removed, whitespace collapsed). */
export function pageText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&rsquo;|&lsquo;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function snippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 50), end = Math.min(text.length, index + length + 50);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

/** Find each signal in the pages. Pure. */
export function detectSignals(pages: Page[]): Record<SignalKey, Finding> {
  const out = {} as Record<SignalKey, Finding>;
  for (const s of SIGNALS) {
    out[s.key] = { found: false };
    for (const p of pages) {
      const text = pageText(p.html);
      const m = s.pattern.exec(text);
      if (m) { out[s.key] = { found: true, evidence: snippet(text, m.index, m[0].length), source: p.url }; break; }
    }
  }
  const widget = pages.flatMap((p) => CHAT_WIDGETS.filter(([, re]) => re.test(p.html)).map(([name]) => ({ name, url: p.url })))[0];
  out.no_chat_widget = widget
    ? { found: false, evidence: `Has a ${widget.name} chat widget`, source: widget.url }
    : { found: pages.length > 0, evidence: pages.length ? 'No live-chat or chatbot widget found on the pages checked' : undefined, source: pages[0]?.url };
  return out;
}

export interface ScoreResult { score: number; reasons: Record<string, unknown> }

/** 0-100: up to 40 from the Google listing (rating, review count), up to 60 from website signals. Pure. */
export function scoreProspect(
  p: { rating: number | null; review_count: number | null; maps_url: string | null },
  findings: Record<SignalKey, Finding> | null,
  siteError?: string,
): ScoreResult {
  const rating = p.rating ?? 0, reviews = p.review_count ?? 0;
  const ratingPts = Math.round(Math.min(1, Math.max(0, (rating - 4.3) / 0.7)) * 20);
  const reviewPts = Math.round(Math.min(1, Math.max(0, Math.log10(Math.max(reviews, 1) / 100) / Math.log10(10))) * 20);
  let score = ratingPts + reviewPts;
  const reasons: Record<string, unknown> = {
    google_rating: { points: ratingPts, value: rating, source: p.maps_url ?? 'Google listing' },
    google_reviews: { points: reviewPts, value: reviews, source: p.maps_url ?? 'Google listing' },
  };
  if (findings) {
    for (const s of SIGNALS) {
      const f = findings[s.key];
      const pts = f.found ? s.points : 0;
      score += pts;
      reasons[s.key] = { ...f, points: pts, label: s.label };
    }
    const w = findings.no_chat_widget;
    const pts = w.found ? NO_WIDGET_POINTS : 0;
    score += pts;
    reasons.no_chat_widget = { ...w, points: pts, label: 'No chat widget yet' };
  }
  if (siteError) reasons.site_error = siteError;
  reasons.checked_at = new Date().toISOString();
  return { score: Math.min(100, score), reasons };
}

const UA = 'Mozilla/5.0 (compatible; BotlySalesResearch/1.0)';
const MAX_BYTES = 1_500_000;

async function fetchHtml(url: string, timeoutMs = 15_000): Promise<{ html: string; finalUrl: string }> {
  const res = await safeFetch(url, { timeoutMs, maxBytes: MAX_BYTES, headers: { 'User-Agent': UA, Accept: 'text/html' } });
  if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (type && !type.includes('html')) throw new Error(`Not an HTML page (${type})`);
  return { html: res.body, finalUrl: res.finalUrl };
}

/** Pick up to `limit` same-site links that likely list treatments, timings or branches. */
export function interestingLinks(html: string, base: string, limit = 3): string[] {
  const host = new URL(base).hostname.replace(/^www\./, '');
  const out: string[] = [];
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
    let u: URL;
    try { u = new URL(m[1] ?? '', base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, '') !== host) continue;
    if (!/(treatment|service|contact|about|branch|location|timing|implant|aligner|smile)/i.test(u.pathname)) continue;
    if (/\.(pdf|jpe?g|png|webp|gif|mp4|zip)$/i.test(u.pathname)) continue;
    const clean = u.origin + u.pathname;
    if (clean !== base && !out.includes(clean)) out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}

/** Fetch the homepage and a few relevant inner pages of the clinic's own website. */
export async function fetchSitePages(website: string): Promise<Page[]> {
  const start = website.startsWith('http') ? website : `https://${website}`;
  const first = await fetchHtml(start);
  const home = first.finalUrl;
  const pages: Page[] = [{ url: home, html: first.html }];
  for (const link of interestingLinks(first.html, home)) {
    try { pages.push({ url: link, html: (await fetchHtml(link, 10_000)).html }); } catch { /* inner page failures are fine */ }
  }
  return pages;
}

/** Fetch + detect + score one prospect. Website errors still give a listing-only score. */
export async function qualifyProspect(p: { website: string | null; rating: number | null; review_count: number | null; maps_url: string | null }): Promise<ScoreResult> {
  if (!p.website) return scoreProspect(p, null, 'No website');
  try {
    const pages = await fetchSitePages(p.website);
    return scoreProspect(p, detectSignals(pages));
  } catch (err) {
    return scoreProspect(p, null, `Could not read website: ${(err as Error).message}`);
  }
}
