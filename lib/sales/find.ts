// Find: Google Maps (Apify) -> local filter -> sales_prospects. Server only (uses APIFY_TOKEN).
// Spend guard: max HARD_MAX places per run, confirmation above CONFIRM_ABOVE. Paid Apify filters,
// reviewer data and lead enrichment stay off; filtering happens here for free.
import "server-only";

export const ACTOR = "compass~crawler-google-places";
export const COST_PER_PLACE_USD = 0.004; // Apify FREE plan price per scraped place (checked 2026-12-03)
export const HARD_MAX = 200;
export const CONFIRM_ABOVE = 150;
export const MONTHLY_FREE_USD = 5;

export type FindInput = { city: string; max: number; confirmed: boolean };

export const estimateCost = (places: number) => +(places * COST_PER_PLACE_USD).toFixed(3);

/** Throws a readable message when the run is not allowed. */
export function validateFind(o: FindInput): void {
  if (!o.city || o.city.trim().length < 2) throw new Error("Enter a city, e.g. Chennai");
  if (!Number.isInteger(o.max) || o.max < 1) throw new Error("Max places must be a whole number above 0");
  if (o.max > HARD_MAX) throw new Error(`Max places is capped at ${HARD_MAX} per run (spend guard)`);
  if (o.max > CONFIRM_ABOVE && !o.confirmed) {
    throw new Error(`Runs above ${CONFIRM_ABOVE} places need confirmation: about $${estimateCost(o.max).toFixed(2)} of Apify credit`);
  }
}

export function apifyConfigured(): boolean {
  return Boolean(process.env.APIFY_TOKEN?.trim());
}

function headers() {
  const token = process.env.APIFY_TOKEN?.trim();
  if (!token) throw new Error("APIFY_TOKEN is not set. Add it in your hosting settings (and .env.local) and redeploy.");
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

export async function startApifyRun(city: string, max: number): Promise<{ runId: string; datasetId: string }> {
  const input = {
    searchStringsArray: ["dental clinic"],
    locationQuery: `${city}, India`,
    maxCrawledPlacesPerSearch: max,
    language: "en",
    // Paid filters deliberately OFF (each costs extra per place); we filter locally for free.
    scrapePlaceDetailPage: false,
    maxReviews: 0,
    maxImages: 0,
    scrapeContacts: false,
    maximumLeadsEnrichmentRecords: 0,
    scrapeReviewsPersonalData: false,
  };
  const res = await fetch(`https://api.apify.com/v2/acts/${ACTOR}/runs`, { method: "POST", headers: headers(), body: JSON.stringify(input) });
  if (!res.ok) throw new Error(`Apify start failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const run = (await res.json()).data as { id: string; defaultDatasetId: string };
  return { runId: run.id, datasetId: run.defaultDatasetId };
}

export type ApifyStatus = { status: string; itemCount: number | null };

export async function getApifyRun(runId: string): Promise<ApifyStatus> {
  const res = await fetch(`https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}`, { headers: headers(), cache: "no-store" });
  if (!res.ok) throw new Error(`Apify status failed: ${res.status}`);
  const d = (await res.json()).data as { status: string; stats?: { datasetItemCount?: number } };
  return { status: d.status, itemCount: d.stats?.datasetItemCount ?? null };
}

export async function fetchApifyItems(datasetId: string): Promise<unknown[]> {
  const res = await fetch(`https://api.apify.com/v2/datasets/${encodeURIComponent(datasetId)}/items?clean=true&format=json`, { headers: headers(), cache: "no-store" });
  if (!res.ok) throw new Error(`Apify dataset fetch failed: ${res.status}`);
  const items = await res.json();
  return Array.isArray(items) ? items : [];
}

export async function abortApifyRun(runId: string): Promise<void> {
  await fetch(`https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}/abort`, { method: "POST", headers: headers() }).catch(() => {});
}

export const APIFY_RUNNING = ["READY", "RUNNING"];
/** Abort a run that has gone on this long: it is stuck and still consuming credit. */
export const APIFY_TIMEOUT_MS = 15 * 60_000;
