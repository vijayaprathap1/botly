"use server";
// Sales pipeline actions. Super admin only (requireAdmin on every call).
// NOTHING here sends a message: drafts are saved, and "mark as sent" only records that the
// super admin sent it by hand.

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { buildDemo, createDemo, demoConfig } from "@/lib/demo/service";
import { UnsafeUrlError } from "@/lib/demo/url-guard";
import { checkDraft, draftMessage, type DraftKind } from "@/lib/sales/pitch";
import { cancelRun, createQualifyRun, refilterRun, runQualify, startFind } from "@/lib/sales/runs";
import { advanceStage, whatsappAllowed, type Stage } from "@/lib/sales/stages";
import {
  addTouch, deleteDraft, EDITABLE_FIELDS, getProspect, getTouch, listTouches, updateProspect, updateTouch, type ProspectPatch,
} from "@/lib/sales/store";
import { demoLinkFor } from "@/lib/sales/demo-link";
import { CHANNELS, OUTCOMES, type Channel, type Outcome } from "@/lib/sales/types";
import { PostgresRateLimiter } from "@/lib/security/rate-limit";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof Error ? e.message : String(e) });
const refresh = () => revalidatePath("/app/admin/agents/sales", "layout");
const inDays = (d: number) => {
  const t = new Date();
  t.setDate(t.getDate() + d);
  t.setHours(9, 0, 0, 0);
  return t.toISOString();
};

/* ---------- Prospects ---------- */

export async function updateProspectAction(id: string, patch: ProspectPatch): Promise<ActionResult> {
  try {
    await requireAdmin();
    const bad = Object.keys(patch).find((k) => !(EDITABLE_FIELDS as readonly string[]).includes(k));
    if (bad) throw new Error(`Field "${bad}" cannot be edited here`);
    await updateProspect(supabaseAdmin(), id, patch);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Find ---------- */

export async function startFindAction(input: { city: string; max: number; confirmed: boolean }): Promise<ActionResult<string>> {
  try {
    const s = await requireAdmin();
    const id = await startFind(supabaseAdmin(), s.userId, { city: String(input.city ?? ""), max: Math.round(Number(input.max)), confirmed: Boolean(input.confirmed) });
    refresh();
    return { ok: true, data: id };
  } catch (e) {
    return fail(e);
  }
}

export async function refilterAction(runId: string): Promise<ActionResult<string>> {
  try {
    const s = await requireAdmin();
    const id = await refilterRun(supabaseAdmin(), s.userId, runId);
    refresh();
    return { ok: true, data: id };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelRunAction(runId: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    await cancelRun(supabaseAdmin(), runId);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Qualify ---------- */

export async function startQualifyAction(ids: string[]): Promise<ActionResult<string>> {
  try {
    const s = await requireAdmin();
    const db = supabaseAdmin();
    const { runId, ids: batch } = await createQualifyRun(db, s.userId, Array.isArray(ids) ? ids.map(String) : []);
    after(() => runQualify(db, runId, batch)); // the page sets maxDuration = 300
    refresh();
    return { ok: true, data: runId };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Demo (Botly's own demo builder) ---------- */

export async function createDemoAction(prospectId: string): Promise<ActionResult> {
  try {
    const s = await requireAdmin();
    const db = supabaseAdmin();
    const p = await getProspect(db, prospectId);
    if (!p) throw new Error("Prospect not found");
    if (!p.website) throw new Error("This clinic has no website to build a demo from");
    // Same limit as the Demos page: they share one budget.
    const limit = await new PostgresRateLimiter(db).hit(`demo:create:${s.userId}`, 10, 3600);
    if (!limit.allowed) throw new Error("You've created 10 demos in the last hour. Try again a little later.");
    let demo;
    try {
      demo = await createDemo(db, { url: p.website, businessName: p.name, maxPages: 15, days: demoConfig.defaultDays, adminEmail: s.email, userId: s.userId });
    } catch (e) {
      if (e instanceof UnsafeUrlError) throw new Error(e.message);
      throw e;
    }
    await updateProspect(db, p.id, { demo_site_id: demo.id, demo_bot_id: demo.bot_id, stage: advanceStage(p.stage, "demo_ready") });
    const row = demo;
    after(() => buildDemo(db, row, { nameGiven: true, userId: s.userId })); // copy + train, 2-4 minutes
    refresh();
    revalidatePath("/app/admin/demos");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Pitch ---------- */

export async function createDraftAction(prospectId: string, channel: Channel, kind: DraftKind): Promise<ActionResult<string>> {
  try {
    await requireAdmin();
    if (!(CHANNELS as readonly string[]).includes(channel)) throw new Error("Unknown channel");
    const db = supabaseAdmin();
    const p = await getProspect(db, prospectId);
    if (!p) throw new Error("Prospect not found");
    const touches = await listTouches(db, p.id);
    if (channel === "whatsapp" && !whatsappAllowed(p.stage, touches.map((t) => t.outcome))) {
      throw new Error("WhatsApp is locked until the clinic has replied or opted in.");
    }
    const link = await demoLinkFor(db, p.demo_site_id);
    const { content } = draftMessage(
      { ...p, score_reasons: JSON.stringify(p.score_reasons), demo_url: link?.status === "ready" ? link.url : null, sender: process.env.SALES_SENDER_NAME ?? null },
      channel,
      kind,
    );
    const check = checkDraft(content);
    if (check.errors.length) throw new Error(check.errors.join(" "));
    const id = await addTouch(db, { prospect_id: p.id, channel, content });
    refresh();
    return { ok: true, data: id };
  } catch (e) {
    return fail(e);
  }
}

export async function saveDraftAction(touchId: string, content: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    const check = checkDraft(String(content ?? ""));
    if (check.errors.length) throw new Error(check.errors.join(" "));
    await updateTouch(supabaseAdmin(), touchId, { content: String(content) });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteDraftAction(touchId: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    await deleteDraft(supabaseAdmin(), touchId);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** The super admin sent it by hand: record sent_at, move to pitched, schedule a follow-up. */
export async function markSentAction(touchId: string): Promise<ActionResult> {
  try {
    await requireAdmin();
    const db = supabaseAdmin();
    const t = await getTouch(db, touchId);
    if (!t) throw new Error("Message not found");
    if (t.sent_at) throw new Error("Already marked as sent");
    const check = checkDraft(t.content);
    if (check.errors.length) throw new Error(check.errors.join(" "));
    await updateTouch(db, touchId, { sent_at: new Date().toISOString() });
    const p = await getProspect(db, t.prospect_id);
    if (p) await updateProspect(db, p.id, { stage: advanceStage(p.stage, "pitched"), next_action: `Follow up (${t.channel}) if no reply`, next_action_at: inDays(3) });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Follow-ups ---------- */

export async function setOutcomeAction(touchId: string, outcome: Outcome): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!(OUTCOMES as readonly string[]).includes(outcome)) throw new Error("Unknown outcome");
    const db = supabaseAdmin();
    const t = await getTouch(db, touchId);
    if (!t) throw new Error("Message not found");
    if (!t.sent_at) throw new Error("Mark the message as sent first");
    await updateTouch(db, touchId, { outcome });
    const p = await getProspect(db, t.prospect_id);
    if (p) {
      const to = (s: Stage) => advanceStage(p.stage, s);
      const plan: Record<Outcome, ProspectPatch> = {
        no_reply: { next_action: "Send a follow-up", next_action_at: inDays(4) },
        opened_demo: { stage: to("opened"), next_action: "Follow up: they opened the demo", next_action_at: inDays(1) },
        replied: { stage: to("replied"), next_action: "Reply and offer a 10-minute call", next_action_at: inDays(0) },
        not_interested: { stage: to("lost"), next_action: null, next_action_at: null },
      };
      await updateProspect(db, p.id, plan[outcome]);
    }
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
