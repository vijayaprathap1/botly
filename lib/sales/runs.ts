// Background work for the sales pipeline, built for serverless:
// - Find: starts an Apify run and returns. The admin page polls /api/admin/agents/sales/runs/<id>/sync,
//   which checks Apify; when the run has succeeded it is claimed once (running -> saving),
//   filtered locally and saved. A stuck run is aborted so it stops using credit.
// - Qualify: runs inside after() of the action (maxDuration 300), progress saved on the run row.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { filterPlaces, type MapsPlace } from "./filter";
import {
  abortApifyRun, APIFY_RUNNING, APIFY_TIMEOUT_MS, estimateCost, fetchApifyItems, getApifyRun, startApifyRun, validateFind, type FindInput,
} from "./find";
import { QUALIFY_MIN_SCORE, qualifyProspect } from "./qualify";
import { advanceStage } from "./stages";
import { createRun, getRun, getRunRaw, listProspects, logRun, updateProspect, updateRun, upsertProspects } from "./store";
import type { SalesRun } from "./types";

/** Most clinics one Qualify run scores, so it finishes inside one 300 s function. */
export const QUALIFY_BATCH = 30;

export async function activeRun(db: SupabaseClient, kind: SalesRun["kind"]): Promise<SalesRun | null> {
  const { data } = await db.from("sales_runs").select("id").eq("kind", kind).in("status", ["running", "saving"]).order("created_at", { ascending: false }).limit(1);
  const id = data?.[0]?.id as string | undefined;
  return id ? getRun(db, id) : null;
}

function summarise(raw: unknown[], city: string) {
  const { kept, rejected, total } = filterPlaces(raw as MapsPlace[], city);
  return { kept, rejected, total };
}

export async function startFind(db: SupabaseClient, userId: string | null, input: FindInput): Promise<string> {
  validateFind(input);
  if (await activeRun(db, "find")) throw new Error("A Find run is already in progress. Wait for it to finish.");
  const city = input.city.trim();
  const { runId, datasetId } = await startApifyRun(city, input.max);
  return createRun(db, {
    kind: "find", label: `${city} · up to ${input.max} places`, city, max_places: input.max,
    apify_run_id: runId, apify_dataset_id: datasetId, created_by: userId,
    log: [`Apify run ${runId} started. Estimated cost ~$${estimateCost(input.max).toFixed(2)}.`],
  });
}

/** Advance a Find run by checking Apify. Safe to call often and from several tabs. */
export async function syncFindRun(db: SupabaseClient, id: string): Promise<SalesRun | null> {
  const run = await getRun(db, id);
  if (!run || run.kind !== "find" || run.status !== "running" || !run.apify_run_id || !run.apify_dataset_id) return run;

  let apify;
  try {
    apify = await getApifyRun(run.apify_run_id);
  } catch (e) {
    await logRun(db, id, `Could not reach Apify (${e instanceof Error ? e.message : e}); will retry.`);
    return getRun(db, id);
  }
  if (APIFY_RUNNING.includes(apify.status)) {
    if (Date.now() - new Date(run.created_at).getTime() > APIFY_TIMEOUT_MS) {
      await abortApifyRun(run.apify_run_id);
      await updateRun(db, id, { status: "failed", error: "Apify took more than 15 minutes; the run was aborted.", finished_at: new Date().toISOString() });
    } else if (apify.itemCount !== null && apify.itemCount !== run.progress_done) {
      await updateRun(db, id, { progress_done: apify.itemCount, progress_total: run.max_places ?? 0 });
    }
    return getRun(db, id);
  }
  if (apify.status !== "SUCCEEDED") {
    await updateRun(db, id, { status: "failed", error: `Apify run ended with status ${apify.status}`, finished_at: new Date().toISOString() });
    return getRun(db, id);
  }

  // Claim: only one caller saves the results.
  const { data: claimed } = await db.from("sales_runs").update({ status: "saving" }).eq("id", id).eq("status", "running").select("id");
  if (!claimed?.length) return getRun(db, id);
  try {
    const raw = await fetchApifyItems(run.apify_dataset_id);
    const { kept, rejected, total } = summarise(raw, run.city ?? "");
    const { inserted, updated } = await upsertProspects(db, kept);
    await updateRun(db, id, {
      status: "done", finished_at: new Date().toISOString(), raw, places: total, cost_usd: estimateCost(total),
      progress_done: total, progress_total: total,
      result: { scraped: total, kept: kept.length, rejected, inserted, updated, prospects: kept.map((k) => ({ name: k.name, rating: k.rating, reviews: k.review_count, website: k.website })) },
    });
    await logRun(db, id, `Done: ${total} scraped, ${kept.length} kept, ${inserted} new, ${updated} refreshed.`);
  } catch (e) {
    await updateRun(db, id, { status: "failed", error: e instanceof Error ? e.message : String(e), finished_at: new Date().toISOString() });
  }
  return getRun(db, id);
}

/** Re-filter a saved Find run's raw results. Free: no Apify call. Recorded as its own run. */
export async function refilterRun(db: SupabaseClient, userId: string | null, sourceId: string): Promise<string> {
  const source = await getRun(db, sourceId);
  const raw = await getRunRaw(db, sourceId);
  if (!source || !raw) throw new Error("That run has no saved results to re-filter");
  const city = source.city ?? "";
  const { kept, rejected, total } = summarise(raw, city);
  const { inserted, updated } = await upsertProspects(db, kept);
  return createRun(db, {
    kind: "find", label: `Re-filter ${city}`, city, status: "done", finished_at: new Date().toISOString(), created_by: userId,
    places: 0, cost_usd: 0, progress_done: total, progress_total: total,
    log: [`Re-filtered ${total} saved places (no Apify cost): ${kept.length} kept, ${inserted} new, ${updated} refreshed.`],
    result: { scraped: total, kept: kept.length, rejected, inserted, updated, prospects: kept.map((k) => ({ name: k.name, rating: k.rating, reviews: k.review_count, website: k.website })) },
  });
}

export async function cancelRun(db: SupabaseClient, id: string): Promise<void> {
  const run = await getRun(db, id);
  if (!run || (run.status !== "running" && run.status !== "saving")) throw new Error("That run is not running");
  if (run.kind === "find" && run.apify_run_id) await abortApifyRun(run.apify_run_id);
  await updateRun(db, id, { status: "cancelled", finished_at: new Date().toISOString() });
  await logRun(db, id, "Cancelled.");
}

export async function createQualifyRun(db: SupabaseClient, userId: string | null, ids: string[]): Promise<{ runId: string; ids: string[] }> {
  if (await activeRun(db, "qualify")) throw new Error("Scoring is already running.");
  const unique = [...new Set(ids)].slice(0, QUALIFY_BATCH);
  if (!unique.length) throw new Error("Select at least one clinic");
  const runId = await createRun(db, {
    kind: "qualify", label: `Scoring ${unique.length} clinic${unique.length === 1 ? "" : "s"}`, created_by: userId,
    progress_total: unique.length, log: ids.length > QUALIFY_BATCH ? [`Scoring the first ${QUALIFY_BATCH}; run again for the rest.`] : [],
  });
  return { runId, ids: unique };
}

/** The scoring itself. Call from after(): reads each clinic's own website, saves score + sources. */
export async function runQualify(db: SupabaseClient, runId: string, ids: string[]): Promise<void> {
  try {
    const targets = (await listProspects(db)).filter((p) => ids.includes(p.id));
    let done = 0, qualified = 0;
    const queue = [...targets];
    const worker = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const now = await getRun(db, runId);
        if (now?.status !== "running") return; // cancelled
        await logRun(db, runId, `Reading ${p.website ?? "no website"} (${p.name})…`);
        const r = await qualifyProspect(p);
        const ok = r.score >= QUALIFY_MIN_SCORE && !r.reasons.site_error;
        const stage = ok ? advanceStage(p.stage, "qualified") : p.stage;
        if (stage !== p.stage) qualified++;
        await updateProspect(db, p.id, { score: r.score, score_reasons: r.reasons, stage });
        done++;
        await updateRun(db, runId, { progress_done: done });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    const final = await getRun(db, runId);
    if (final?.status === "running") {
      await logRun(db, runId, `Done: ${done} scored, ${qualified} moved to Qualified (score ≥ ${QUALIFY_MIN_SCORE}).`, {
        status: "done", finished_at: new Date().toISOString(), result: { scored: done, qualified },
      });
    }
  } catch (e) {
    await updateRun(db, runId, { status: "failed", error: e instanceof Error ? e.message : String(e), finished_at: new Date().toISOString() });
  }
}
