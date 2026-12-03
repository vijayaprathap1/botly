/**
 * Sales agent CLI, for running the pipeline from Claude Code. It uses the same code and
 * database as the super-admin dashboard (/app/admin/agents/sales), so runs, spend and
 * prospects show up in both. Uses the service role from .env.local: operator only.
 *
 *   npm run agent:sales -- find --city Chennai [--max 100] [--yes]
 *   npm run agent:sales -- refilter --run <runId>
 *   npm run agent:sales -- qualify [--all-unscored | --ids id1,id2]
 *   npm run agent:sales -- status
 *
 * Never sends any message. Prints a JSON summary on stdout; progress goes to stderr.
 */
import { existsSync, readFileSync } from "node:fs";

for (const f of [".env.local", ".env"]) {
  if (!existsSync(f)) continue;
  for (const raw of readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(raw);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  }
}

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(`--${name}`);
const log = (s: string) => process.stderr.write(`${s}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // Imported after .env.local is loaded (the Supabase client reads env on first use).
  const { supabaseAdmin } = await import("@/lib/supabase/admin");
  const runs = await import("@/lib/sales/runs");
  const store = await import("@/lib/sales/store");
  const { MONTHLY_FREE_USD } = await import("@/lib/sales/find");
  const db = supabaseAdmin();
  const cmd = process.argv[2];

  if (cmd === "find") {
    const city = arg("city") ?? "";
    const max = Number(arg("max") ?? 100);
    const id = await runs.startFind(db, null, { city, max, confirmed: flag("yes") });
    log(`Apify run started (sales run ${id}). Waiting for results…`);
    let run = await store.getRun(db, id);
    while (run && (run.status === "running" || run.status === "saving")) {
      await sleep(5000);
      run = await runs.syncFindRun(db, id);
      if (run?.status === "running") log(`  ${run.progress_done} places scraped…`);
    }
    if (!run || run.status !== "done") throw new Error(run?.error ?? `Run ended: ${run?.status}`);
    const spent = await store.spendThisMonth(db);
    console.log(JSON.stringify({ run: id, city, ...run.result, cost_usd: run.cost_usd, spent_this_month_usd: spent, free_left_usd: +(MONTHLY_FREE_USD - spent).toFixed(2) }, null, 2));
    return;
  }

  if (cmd === "refilter") {
    const id = await runs.refilterRun(db, null, arg("run") ?? "");
    console.log(JSON.stringify((await store.getRun(db, id))?.result ?? {}, null, 2));
    return;
  }

  if (cmd === "qualify") {
    const all = await store.listProspects(db);
    const ids = flag("all-unscored")
      ? all.filter((p) => p.score === null && p.stage !== "lost").map((p) => p.id)
      : (arg("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const { runId, ids: batch } = await runs.createQualifyRun(db, null, ids);
    log(`Scoring ${batch.length} clinic(s)${ids.length > batch.length ? ` (first ${batch.length} of ${ids.length}; run again for the rest)` : ""}…`);
    await runs.runQualify(db, runId, batch);
    const run = await store.getRun(db, runId);
    const scored = (await store.listProspects(db)).filter((p) => batch.includes(p.id))
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .map((p) => ({ name: p.name, score: p.score, stage: p.stage, website: p.website }));
    console.log(JSON.stringify({ run: runId, status: run?.status, error: run?.error, ...run?.result, prospects: scored }, null, 2));
    return;
  }

  if (cmd === "status") {
    const [prospects, touches, spent] = await Promise.all([store.listProspects(db), store.listTouches(db), store.spendThisMonth(db)]);
    const byStage: Record<string, number> = {};
    for (const p of prospects) byStage[p.stage] = (byStage[p.stage] ?? 0) + 1;
    console.log(JSON.stringify({ prospects: prospects.length, byStage, drafts: touches.filter((t) => !t.sent_at).length, spent_this_month_usd: spent }, null, 2));
    return;
  }

  throw new Error("Usage: npm run agent:sales -- <find|refilter|qualify|status> [options]. See agents/sales/CLAUDE.md");
}

main().catch((e) => {
  log(`Error: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
