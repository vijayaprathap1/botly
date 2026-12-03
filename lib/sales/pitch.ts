// Pitch / follow-up drafts from templates. No LLM. Every personal line uses only a fact that
// Qualify saved with its source (website page or Google listing). Never invent facts.
// Drafts are only ever SAVED; the super admin sends by hand and then marks them sent.
import type { Channel } from './types';

export interface Fact { key: string; text: string; source: string }

export interface PitchInput {
  name: string;
  city: string;
  rating: number | null;
  review_count: number | null;
  maps_url: string | null;
  score_reasons: string | null;
  demo_url?: string | null;
  sender?: string | null;
}

type Reasons = Record<string, { found?: boolean; source?: string; evidence?: string } | unknown>;

function parseReasons(raw: string | null): Reasons {
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}

/** The facts we are allowed to use for this clinic, each with its source. */
export function usableFacts(p: PitchInput): Fact[] {
  const r = parseReasons(p.score_reasons);
  const facts: Fact[] = [];
  if (p.rating && p.review_count) {
    facts.push({ key: 'google', text: `${p.rating.toFixed(1)}★ from ${p.review_count.toLocaleString('en-IN')} Google reviews`, source: p.maps_url ?? 'Google listing' });
  }
  const has = (k: string) => {
    const f = r[k] as { found?: boolean; source?: string } | undefined;
    return f?.found && f.source ? f.source : null;
  };
  const add = (k: string, text: string) => { const s = has(k); if (s) facts.push({ key: k, text, source: s }); };
  add('implants', 'offers dental implants');
  add('aligners', 'offers clear aligners');
  add('smile_design', 'offers smile design');
  add('multiple_branches', 'has more than one branch');
  add('open_evenings', 'is open into the evening');
  add('tamil_or_hindi', 'has Tamil/Hindi content on the website');
  add('no_chat_widget', 'has no chat assistant on the website yet');
  return facts;
}

/** Things a draft must never say — checked on every save. (Appointment booking shipped in
 *  Botly 0016, so it may be pitched now; add new rules here if something must not be promised.) */
const FORBIDDEN: [RegExp, string][] = [];

export interface DraftCheck { errors: string[]; warnings: string[] }

export function checkDraft(content: string): DraftCheck {
  const errors = FORBIDDEN.filter(([re]) => re.test(content)).map(([, msg]) => msg);
  const warnings: string[] = [];
  const placeholders = content.match(/\[[A-Za-z][^\]]{1,40}\]/g);
  if (placeholders) warnings.push(`Fill in before sending: ${[...new Set(placeholders)].join(', ')}`);
  return { errors, warnings };
}

function treatments(facts: Fact[]): string | null {
  const names: Record<string, string> = { implants: 'implants', aligners: 'clear aligners', smile_design: 'smile design' };
  const t = facts.map((f) => names[f.key]).filter((x): x is string => Boolean(x));
  if (!t.length) return null;
  return t.length === 1 ? t[0]! : `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}`;
}

export type DraftKind = 'first' | 'followup';

/** Build a draft for one channel. Returns the text plus the facts (with sources) it used. */
export function draftMessage(p: PitchInput, channel: Channel, kind: DraftKind = 'first'): { content: string; used: Fact[] } {
  const facts = usableFacts(p);
  const used: Fact[] = [];
  const use = (k: string) => { const f = facts.find((x) => x.key === k); if (f) used.push(f); return f; };
  const google = use('google');
  const evening = use('open_evenings');
  const treat = treatments(facts);
  if (treat) facts.filter((f) => ['implants', 'aligners', 'smile_design'].includes(f.key)).forEach((f) => used.push(f));
  const noWidget = use('no_chat_widget');
  const demo = p.demo_url ?? '[demo link]';
  const sender = p.sender?.trim() || '[Your name]';

  const hook = [
    google && `${p.name} has ${google.text} — a strong reputation in ${p.city}.`,
    treat && `I saw on your website that you offer ${treat}; patients usually have a lot of questions before they commit to these.`,
  ].filter(Boolean).join(' ');
  const evenings = evening
    ? 'You are open into the evening, but many patients still look up treatments late at night after reception has closed.'
    : 'Many patients look up treatments late at night, after reception has closed.';
  const offer = 'Botly is an assistant we set up on your website for you. It answers those after-hours enquiries in Tamil or English, takes a callback request so your team can call the patient back the next morning, and can let patients book an appointment slot if you switch booking on.';
  const widget = noWidget ? 'Your website does not have a chat assistant yet, so this would be the first point of contact for night-time visitors.' : '';

  let content: string;
  if (kind === 'followup') {
    content = channel === 'email'
      ? `Subject: Re: After-hours enquiries at ${p.name}\n\nHi ${p.name} team,\n\nJust following up on my earlier note. The demo built from your own website is here: ${demo}\n\nIt shows how a patient asking about treatments at night gets an answer in Tamil or English and leaves a callback request for your team.\n\nWould a 10-minute look this week be useful?\n\nThanks,\n${sender}`
      : `Hi, following up on my earlier message about ${p.name}. The demo built from your website is here: ${demo} — happy to walk you through it in 10 minutes. ${sender}`;
  } else if (channel === 'email') {
    content = `Subject: After-hours enquiries at ${p.name}\n\nHi ${p.name} team,\n\n${hook}\n\n${evenings} ${offer}${widget ? `\n\n${widget}` : ''}\n\nI made a short demo using your own website content: ${demo}\n\nWould you be open to a 10-minute look this week?\n\nThanks,\n${sender}`;
  } else if (channel === 'instagram' || channel === 'whatsapp' || channel === 'other') {
    content = `Hi ${p.name} team! ${google ? `Congrats on ${google.text}. ` : ''}${treat ? `I noticed you offer ${treat}. ` : ''}I set up website assistants that answer after-hours patient enquiries in Tamil or English and collect callback requests (and appointment bookings if they want). I made a quick demo from your website: ${demo} — would you like to see it? ${sender}`;
  } else if (channel === 'call') {
    content = `Call script — ${p.name}\n\n1. Intro: "Hi, I'm ${sender}. I help dental clinics in ${p.city} answer patient enquiries that come in after hours."\n${google ? `2. Hook: "${p.name} has ${google.text}."\n` : ''}${treat ? `3. "Your website mentions ${treat}; patients often ask about these at night."\n` : ''}4. Offer: website assistant, Tamil or English, takes callback requests overnight, optional appointment booking.\n5. Ask: "Can I send you a demo built from your own website?" Demo: ${demo}\n6. Note who you spoke to and the outcome.`;
  } else {
    content = `Visit notes — ${p.name}\n\nTalking points:\n${google ? `• ${google.text}\n` : ''}${treat ? `• Website mentions ${treat}\n` : ''}${evening ? '• Open into the evening\n' : ''}• Offer: after-hours enquiries answered in Tamil or English, callback requests, optional appointment booking\n• Show the demo on your phone: ${demo}\n• Ask for the decision-maker's name and a good time to follow up`;
  }
  return { content, used };
}
