// Sales pipeline data access (service role). Callers must have passed requireAdmin() first.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProspectRow } from "./filter";
import { STAGES } from "./stages";
import { CHANNELS, type Channel, type Prospect, type SalesRun, type Touch } from "./types";

/** Prospect fields the pipeline may change. Maps fields (name, rating, ...) only change via Find. */
export const PIPELINE_FIELDS = ["stage", "next_action", "next_action_at", "score", "score_reasons", "demo_bot_id", "demo_site_id"] as const;
/** The subset edited by hand on the prospect page. */
export const EDITABLE_FIELDS = ["stage", "next_action", "next_action_at"] as const;
export type ProspectPatch = Partial<{
  stage: string;
  next_action: string | null;
  next_action_at: string | null;
  score: number | null;
  score_reasons: Record<string, unknown>;
  demo_bot_id: string | null;
  demo_site_id: string | null;
}>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** Validates a prospect patch. Unknown fields, bad stages, dates, scores and ids are rejected. */
export function cleanPatch(patch: Record<string, unknown>): ProspectPatch {
  const out: ProspectPatch = {};
  for (const [k, raw] of Object.entries(patch)) {
    if (!(PIPELINE_FIELDS as readonly string[]).includes(k)) throw new Error(`Field "${k}" cannot be edited`);
    const v = blank(raw) ? null : String(raw).trim();
    switch (k) {
      case "stage":
        if (v === null || !(STAGES as readonly string[]).includes(v)) throw new Error(`Unknown stage "${v}"`);
        out.stage = v;
        break;
      case "next_action_at":
        if (v !== null && Number.isNaN(Date.parse(v))) throw new Error(`Bad date "${v}"`);
        out.next_action_at = v === null ? null : new Date(v).toISOString();
        break;
      case "score": {
        const n = v === null ? null : Number(v);
        if (n !== null && (!Number.isInteger(n) || n < 0 || n > 100)) throw new Error(`Score must be 0-100, got "${v}"`);
        out.score = n;
        break;
      }
      case "score_reasons":
        if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new Error("score_reasons must be an object");
        out.score_reasons = raw as Record<string, unknown>;
        break;
      case "demo_bot_id":
      case "demo_site_id":
        if (v !== null && !UUID.test(v)) throw new Error(`${k} must be a UUID`);
        out[k] = v;
        break;
      default:
        out.next_action = v;
    }
  }
  return out;
}

function toProspect(r: Record<string, unknown>): Prospect {
  return {
    ...(r as unknown as Prospect),
    rating: r.rating === null || r.rating === undefined ? null : Number(r.rating),
    review_count: r.review_count === null || r.review_count === undefined ? null : Number(r.review_count),
    score: r.score === null || r.score === undefined ? null : Number(r.score),
    score_reasons: (r.score_reasons as Record<string, unknown> | null) ?? {},
  };
}

export async function listProspects(db: SupabaseClient): Promise<Prospect[]> {
  const out: Prospect[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("sales_prospects").select("*").order("created_at", { ascending: false }).range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []).map(toProspect));
    if (!data || data.length < 1000) return out;
  }
}

export async function getProspect(db: SupabaseClient, id: string): Promise<Prospect | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await db.from("sales_prospects").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toProspect(data) : null;
}

export async function updateProspect(db: SupabaseClient, id: string, patch: ProspectPatch): Promise<void> {
  const clean = cleanPatch(patch as Record<string, unknown>);
  const { error, count } = await db.from("sales_prospects").update(clean, { count: "exact" }).eq("id", id);
  if (error) throw new Error(error.message);
  if (!count) throw new Error("Prospect not found");
}

/** Insert new prospects, refresh Maps fields of existing ones (by place_id). Never touches pipeline fields. */
export async function upsertProspects(db: SupabaseClient, rows: ProspectRow[]): Promise<{ inserted: number; updated: number }> {
  if (!rows.length) return { inserted: 0, updated: 0 };
  const { data: existing, error: e1 } = await db.from("sales_prospects").select("place_id").in("place_id", rows.map((r) => r.place_id));
  if (e1) throw new Error(e1.message);
  const have = new Set((existing ?? []).map((r) => r.place_id as string));
  const { error: e2 } = await db.from("sales_prospects").upsert(rows, { onConflict: "place_id" });
  if (e2) throw new Error(e2.message);
  const updated = rows.filter((r) => have.has(r.place_id)).length;
  return { inserted: rows.length - updated, updated };
}

/* ---------- Touches ---------- */

export async function listTouches(db: SupabaseClient, prospectId?: string): Promise<Touch[]> {
  let q = db.from("sales_touches").select("*").order("created_at", { ascending: false }).limit(5000);
  if (prospectId) q = q.eq("prospect_id", prospectId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as Touch[];
}

export async function getTouch(db: SupabaseClient, id: string): Promise<Touch | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await db.from("sales_touches").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Touch | null) ?? null;
}

export async function addTouch(db: SupabaseClient, t: { prospect_id: string; channel: Channel; content: string }): Promise<string> {
  if (!(CHANNELS as readonly string[]).includes(t.channel)) throw new Error(`Unknown channel "${t.channel}"`);
  if (blank(t.content)) throw new Error("Message cannot be empty");
  const { data, error } = await db.from("sales_touches").insert(t).select("id").single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/** Edit a touch. Text can change only while it is a draft. */
export async function updateTouch(db: SupabaseClient, id: string, patch: { content?: string; sent_at?: string | null; outcome?: string | null }): Promise<void> {
  if (patch.content !== undefined && blank(patch.content)) throw new Error("Message cannot be empty");
  let q = db.from("sales_touches").update(patch, { count: "exact" }).eq("id", id);
  if (patch.content !== undefined) q = q.is("sent_at", null);
  const { error, count } = await q;
  if (error) throw new Error(error.message);
  if (!count) throw new Error(patch.content !== undefined ? "This message was already sent; its text cannot change" : "Message not found");
}

export async function deleteDraft(db: SupabaseClient, id: string): Promise<void> {
  const { error, count } = await db.from("sales_touches").delete({ count: "exact" }).eq("id", id).is("sent_at", null);
  if (error) throw new Error(error.message);
  if (!count) throw new Error("Draft not found (sent messages cannot be deleted)");
}

/* ---------- Runs ---------- */

const RUN_COLUMNS = "id, created_at, finished_at, kind, status, label, city, max_places, apify_run_id, apify_dataset_id, places, cost_usd, progress_done, progress_total, log, result, error";

export async function listRuns(db: SupabaseClient, kind: SalesRun["kind"], limit = 20): Promise<SalesRun[]> {
  const { data, error } = await db.from("sales_runs").select(RUN_COLUMNS).eq("kind", kind).order("created_at", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ ...r, cost_usd: Number(r.cost_usd ?? 0) })) as SalesRun[];
}

export async function getRun(db: SupabaseClient, id: string): Promise<SalesRun | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await db.from("sales_runs").select(RUN_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? ({ ...data, cost_usd: Number(data.cost_usd ?? 0) } as SalesRun) : null;
}

export async function createRun(db: SupabaseClient, run: Partial<SalesRun> & { kind: SalesRun["kind"]; label: string; created_by: string | null }): Promise<string> {
  const { data, error } = await db.from("sales_runs").insert(run).select("id").single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function updateRun(db: SupabaseClient, id: string, patch: Partial<SalesRun> & { raw?: unknown }): Promise<void> {
  const { error } = await db.from("sales_runs").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
}

/** Append a progress line (keeps the last 100). One writer per run, so read-then-write is fine. */
export async function logRun(db: SupabaseClient, id: string, line: string, extra: Partial<SalesRun> = {}): Promise<void> {
  const { data } = await db.from("sales_runs").select("log").eq("id", id).maybeSingle();
  const log = [...((data?.log as string[] | null) ?? []), line].slice(-100);
  await updateRun(db, id, { ...extra, log });
}

/** Estimated Apify spend in the current calendar month (UTC), from saved Find runs. */
export async function spendThisMonth(db: SupabaseClient, now = new Date()): Promise<number> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const { data, error } = await db.from("sales_runs").select("cost_usd").eq("kind", "find").gte("created_at", start);
  if (error) throw new Error(error.message);
  return +(data ?? []).reduce((a, r) => a + Number(r.cost_usd ?? 0), 0).toFixed(3);
}

/** A saved Find run's raw Maps items, for free re-filtering. */
export async function getRunRaw(db: SupabaseClient, id: string): Promise<unknown[] | null> {
  const { data, error } = await db.from("sales_runs").select("raw").eq("id", id).eq("kind", "find").maybeSingle();
  if (error) throw new Error(error.message);
  return Array.isArray(data?.raw) ? (data!.raw as unknown[]) : null;
}
