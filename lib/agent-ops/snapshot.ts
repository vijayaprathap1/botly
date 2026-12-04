// Read-only, redacted input for each agent. Built by the workflow step that holds the service
// role (agents/runtime/cli.ts snapshot); the agent itself never gets a database key. Visitor
// emails and phone numbers are masked before anything leaves the database.

import type { SupabaseClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { plans } from "@/lib/plans";
import { monthKey } from "@/lib/quota";

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /(?:\+?\d[\d\s().-]{6,}\d)/g;
export const redact = (s: string | null | undefined): string => (s ?? "").replace(EMAIL, "[email]").replace(PHONE, "[phone]");
const cut = (s: string | null | undefined, n: number) => {
  const t = s ?? "";
  return t.length > n ? `${t.slice(0, n)}\n…[cut]` : t;
};
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

type Org = {
  id: string; name: string; plan: string; business_type: string | null; created_at: string; subscription_status: string;
  trial_ends_at: string | null; trial_replies_used: number | null; trial_reply_limit: number | null; suspended: boolean; self_serve: boolean;
  profile_markdown: string | null; is_demo: boolean;
};

async function realOrgs(db: SupabaseClient): Promise<Org[]> {
  const { data, error } = await db
    .from("organizations")
    .select("id, name, plan, business_type, created_at, subscription_status, trial_ends_at, trial_replies_used, trial_reply_limit, suspended, self_serve, profile_markdown, is_demo")
    .eq("is_demo", false)
    .limit(5000);
  if (error) throw new Error(`organizations: ${error.message}`);
  return (data ?? []) as Org[];
}

async function botsOf(db: SupabaseClient, orgIds: string[]) {
  if (!orgIds.length) return [];
  const { data } = await db.from("bots").select("id, org_id, status, allowed_origins, created_at").in("org_id", orgIds);
  return (data ?? []) as { id: string; org_id: string; status: string; allowed_origins: string[]; created_at: string }[];
}

/** Platform numbers, aggregated. No customer names. */
export async function platformMetrics(db: SupabaseClient) {
  const orgs = await realOrgs(db);
  const bots = await botsOf(db, orgs.map((o) => o.id));
  const botIds = bots.map((b) => b.id);
  const now = new Date();
  const thisMonth = monthKey(now, "Asia/Kolkata");
  const lastMonth = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 15), "Asia/Kolkata");
  const usage = botIds.length
    ? ((await db.from("usage_monthly").select("bot_id, month, conversations, messages, cost_usd").in("bot_id", botIds).in("month", [thisMonth, lastMonth])).data ?? [])
    : [];
  const sum = (m: string) => usage.filter((u) => String(u.month).startsWith(m.slice(0, 7))).reduce(
    (a, u) => ({ conversations: a.conversations + (u.conversations ?? 0), messages: a.messages + (u.messages ?? 0), cost_usd: +(a.cost_usd + Number(u.cost_usd ?? 0)).toFixed(4) }),
    { conversations: 0, messages: 0, cost_usd: 0 },
  );
  const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;
  const [leads30, unansweredOpen] = botIds.length
    ? await Promise.all([
        count(db.from("leads").select("id", { count: "exact", head: true }).in("bot_id", botIds).gte("created_at", daysAgo(30))),
        count(db.from("unanswered_questions").select("id", { count: "exact", head: true }).in("bot_id", botIds).eq("status", "open")),
      ])
    : [0, 0];
  const by = <K extends string>(f: (o: Org) => K) => orgs.reduce<Record<string, number>>((a, o) => ((a[f(o)] = (a[f(o)] ?? 0) + 1), a), {});
  const sales = await db.from("sales_prospects").select("stage");
  const p = plans();
  return {
    generated_at: now.toISOString(),
    workspaces: orgs.length,
    by_plan: by((o) => o.plan),
    by_subscription_status: by((o) => o.subscription_status),
    by_business_type: by((o) => o.business_type ?? "unknown"),
    paying_active: orgs.filter((o) => o.plan !== "trial" && o.plan !== "free" && o.subscription_status === "active").length,
    trials_active: orgs.filter((o) => o.plan === "trial" && o.trial_ends_at && new Date(o.trial_ends_at) > now).length,
    signups_7d: orgs.filter((o) => o.created_at >= daysAgo(7)).length,
    signups_30d: orgs.filter((o) => o.created_at >= daysAgo(30)).length,
    suspended: orgs.filter((o) => o.suspended).length,
    bots_live: bots.filter((b) => b.status === "live").length,
    bots_installed_on_a_site: bots.filter((b) => (b.allowed_origins ?? []).length > 0).length,
    usage_this_month: sum(thisMonth),
    usage_last_month: sum(lastMonth),
    leads_last_30d: leads30,
    unanswered_open: unansweredOpen,
    sales_pipeline: sales.error ? null : (sales.data ?? []).reduce<Record<string, number>>((a, r) => ((a[r.stage] = (a[r.stage] ?? 0) + 1), a), {}),
    price_list_inr_per_month: Object.fromEntries(Object.values(p).map((d) => [d.id, d.priceInr])),
    usd_inr: Number(process.env.USD_INR ?? 88),
  };
}

async function recentReports(db: SupabaseClient, keys: string[] | null, limit: number, chars = 3000) {
  let q = db.from("agent_runs").select("agent_key, created_at, summary, report_markdown").eq("status", "done").order("created_at", { ascending: false }).limit(limit);
  if (keys) q = q.in("agent_key", keys);
  const { data } = await q;
  return (data ?? []).map((r) => ({ agent: r.agent_key, at: r.created_at, summary: r.summary, report: cut(r.report_markdown, chars) }));
}

async function unansweredThemes(db: SupabaseClient, limit: number) {
  const orgs = await realOrgs(db);
  const bots = await botsOf(db, orgs.map((o) => o.id));
  if (!bots.length) return [];
  const typeByBot = new Map(bots.map((b) => [b.id, orgs.find((o) => o.id === b.org_id)?.business_type ?? "unknown"]));
  const { data } = await db.from("unanswered_questions").select("bot_id, question, count, language").in("bot_id", bots.map((b) => b.id)).eq("status", "open").order("count", { ascending: false }).limit(limit);
  return (data ?? []).map((q) => ({ business_type: typeByBot.get(q.bot_id), question: redact(q.question), times_asked: q.count, language: q.language }));
}

async function customerSuccessInput(db: SupabaseClient) {
  const orgs = (await realOrgs(db)).filter((o) => !o.suspended);
  const bots = (await botsOf(db, orgs.map((o) => o.id))).filter((b) => b.status === "live");
  const out = [];
  for (const b of bots) {
    const { data: qs } = await db.from("unanswered_questions").select("id, question, count, language, last_asked_at").eq("bot_id", b.id).eq("status", "open").order("count", { ascending: false }).limit(25);
    if (!qs?.length) continue;
    const { data: faqs } = await db.from("knowledge_sources").select("title").eq("bot_id", b.id).eq("status", "approved").limit(120);
    const org = orgs.find((o) => o.id === b.org_id)!;
    out.push({
      bot_id: b.id,
      business: org.name,
      business_type: org.business_type,
      business_profile: cut(org.profile_markdown, 6000),
      knowledge_titles: (faqs ?? []).map((f) => f.title),
      open_questions: qs.map((q) => ({ question_id: q.id, question: redact(q.question), times_asked: q.count, language: q.language, last_asked_at: q.last_asked_at })),
    });
    if (out.length >= 15) break;
  }
  return { bots: out };
}

async function trialInput(db: SupabaseClient) {
  const now = Date.now();
  const orgs = (await realOrgs(db)).filter((o) => o.plan === "trial" && !o.suspended && o.trial_ends_at && new Date(o.trial_ends_at).getTime() > now - 2 * 86_400_000);
  const bots = await botsOf(db, orgs.map((o) => o.id));
  const { data: past } = await db.from("agent_approvals").select("payload, created_at, status").eq("action_type", "message_draft").gte("created_at", daysAgo(20));
  const out = [];
  for (const o of orgs) {
    const ob = bots.filter((b) => b.org_id === o.id);
    const ids = ob.map((b) => b.id);
    const [conv, leads, afterHours] = ids.length
      ? await Promise.all([
          db.from("conversations").select("id", { count: "exact", head: true }).in("bot_id", ids).eq("is_test", false),
          db.from("leads").select("id", { count: "exact", head: true }).in("bot_id", ids),
          db.from("leads").select("created_at").in("bot_id", ids).limit(500),
        ])
      : [{ count: 0 }, { count: 0 }, { data: [] as { created_at: string }[] }];
    // After hours in IST: 20:00–08:00.
    const ah = ("data" in afterHours ? afterHours.data ?? [] : []).filter((l) => {
      const h = (new Date(l.created_at).getUTCHours() + 5.5) % 24;
      return h >= 20 || h < 8;
    }).length;
    out.push({
      org_id: o.id,
      business: o.name,
      business_type: o.business_type,
      trial_day: Math.floor((now - new Date(o.created_at).getTime()) / 86_400_000),
      trial_ends_at: o.trial_ends_at,
      replies_used: o.trial_replies_used,
      reply_limit: o.trial_reply_limit,
      bot_live: ob.some((b) => b.status === "live"),
      installed_on_site: ob.some((b) => (b.allowed_origins ?? []).length > 0),
      conversations: conv.count ?? 0,
      leads: leads.count ?? 0,
      leads_after_hours: ah,
      drafts_already_made: (past ?? []).filter((p) => (p.payload as { org_id?: string })?.org_id === o.id).map((p) => ({ trial_day: (p.payload as { trial_day?: number }).trial_day, at: p.created_at, status: p.status })),
    });
  }
  return { trial_workspaces: out, upgrade_url: `${(process.env.NEXT_PUBLIC_APP_URL ?? "https://botly.in").replace(/\/+$/, "")}/app/billing` };
}

function git(args: string[]): string {
  try {
    return execFileSync("git", args, { encoding: "utf8", maxBuffer: 20_000_000 });
  } catch {
    return "";
  }
}

function recentCommits(days: number, withDiff: boolean) {
  const since = `--since=${days}.days`;
  const log = git(["log", since, "--no-merges", "--format=%h %ad %s", "--date=short", "--stat"]);
  if (!withDiff) return { log: cut(log, 15_000) };
  const first = git(["rev-list", since, "--no-merges", "--reverse", "HEAD"]).trim().split("\n")[0];
  const range = first ? [`${first}~1`, "HEAD"] : null;
  return { log: cut(log, 15_000), ...(range ? codeFirstDiff(range) : { diff: "" }) };
}

async function opsInput(db: SupabaseClient) {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "https://botly.in").replace(/\/+$/, "");
  let health: unknown = null;
  try {
    const r = await fetch(`${base}/api/health?deep=1`, { signal: AbortSignal.timeout(20_000) });
    health = { status: r.status, body: cut(await r.text(), 4000) };
  } catch (e) {
    health = { error: e instanceof Error ? e.message : String(e) };
  }
  const { data: msgs } = await db.from("messages").select("first_token_ms, latency_ms").eq("role", "assistant").gte("created_at", daysAgo(7)).not("first_token_ms", "is", null).limit(5000);
  const pct = (xs: number[], p: number) => (xs.length ? xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] : null);
  const ttft = (msgs ?? []).map((m) => m.first_token_ms as number);
  const lat = (msgs ?? []).map((m) => m.latency_ms as number).filter((x) => typeof x === "number");
  const { data: failed } = await db.from("agent_runs").select("agent_key, created_at, error").eq("status", "failed").gte("created_at", daysAgo(7));
  return {
    app_url: base,
    health,
    replies_last_7d: ttft.length,
    first_token_ms: { p50: pct(ttft, 0.5), p95: pct(ttft, 0.95) },
    total_latency_ms: { p50: pct(lat, 0.5), p95: pct(lat, 0.95) },
    failed_agent_runs_7d: failed ?? [],
    recent_commits: recentCommits(7, false),
  };
}

const NOT_CODE = [":(exclude)package-lock.json", ":(exclude)public/*", ":(exclude)*.md", ":(exclude).claude/*", ":(exclude)docs/*", ":(exclude)research_notes/*", ":(exclude)reports/*"];
const DIFF_BUDGET = 120_000;

/**
 * A review diff that fits the budget without silently losing code: server code first, then
 * the rest, and the full list of changed files so the reviewer knows what to read if it is cut.
 */
function codeFirstDiff(range: string[]) {
  const stat = git(["diff", "--stat=200", ...range]);
  const first = git(["diff", ...range, "--", "lib", "app", "supabase", "agents", ".github", "widget", ...NOT_CODE]);
  const rest = git(["diff", ...range, "--", ".", ":(exclude)lib", ":(exclude)app", ":(exclude)supabase", ":(exclude)agents", ":(exclude).github", ":(exclude)widget", ...NOT_CODE]);
  const all = `${first}${rest}`;
  const truncated = all.length > DIFF_BUDGET;
  return {
    changed_files: cut(stat, 20_000),
    diff: cut(all, DIFF_BUDGET),
    ...(truncated ? { diff_truncated: "The diff was cut. Read every file in changed_files that the diff does not show from the repository before giving a verdict; never PASS on a partial read." } : {}),
  };
}

// Never starts with "-", so git cannot read a branch name as an option.
export const SAFE_REF = /^\w[\w./-]{0,119}$/;

/** The diff of a pull request branch against its base, for QA's review. */
function branchDiff(branch: string, base: string) {
  if (!SAFE_REF.test(branch) || !SAFE_REF.test(base) || branch.includes("..")) return null;
  git(["fetch", "--no-tags", "origin", base, branch]);
  const range = `origin/${base}...origin/${branch}`;
  return {
    branch,
    base,
    log: cut(git(["log", "--format=%h %s", range]), 5000),
    ...codeFirstDiff([range]),
  };
}

/** What every team agent sees: this week's goals and the work in flight. */
async function teamContext(db: SupabaseClient) {
  const [memo, open] = await Promise.all([
    recentReports(db, ["ceo-strategist"], 1, 3000),
    db.from("agent_tasks").select("from_agent, to_agent, title, status").in("status", ["queued", "running"]).order("created_at").limit(20),
  ]);
  return { weekly_goals_from_ceo: memo[0] ?? null, team_tasks_in_progress: open.data ?? [] };
}

export type TaskInput = {
  id: string; from_agent: string; title: string; brief: string; context: Record<string, unknown>;
  source_report: { agent: string; summary: string | null; report: string } | null;
};

/**
 * The input file for one agent. `task` is the founder's request on a manual run; `handed` is
 * the task-board item this run works on (with the report of the agent that handed it over).
 */
export async function buildSnapshot(db: SupabaseClient, key: string, task: string | null, handed: TaskInput | null = null): Promise<Record<string, unknown> & { skip?: string }> {
  const team = await teamContext(db).catch(() => null);
  const base = { agent: key, task: task || null, today: new Date().toISOString().slice(0, 10), team, handed_to_you: handed };
  const pr = handed?.context as { branch?: string; base?: string; pr_url?: string } | undefined;
  switch (key) {
    case "ceo-strategist":
      return { ...base, metrics: await platformMetrics(db), recent_agent_reports: await recentReports(db, null, 12, 1500), your_last_memos: await recentReports(db, ["ceo-strategist"], 2) };
    case "product-manager":
      return { ...base, metrics: await platformMetrics(db), unanswered_question_themes: await unansweredThemes(db, 80), latest_ceo_memo: await recentReports(db, ["ceo-strategist"], 1, 8000), your_last_prds: await recentReports(db, ["product-manager"], 3, 800) };
    case "bizdev-analyst":
    case "content-marketer":
      return { ...base, metrics: await platformMetrics(db), your_last_outputs: await recentReports(db, [key], 3, 1500) };
    case "cto-advisor":
    case "system-architect":
    case "solution-architect":
    case "ui-ux-designer":
      return { ...base, metrics: await platformMetrics(db), recent_commits: recentCommits(30, false), your_last_outputs: await recentReports(db, [key], 2, 2000) };
    case "fullstack-dev":
      return { ...base, metrics: null };
    case "qa-security-reviewer": {
      if (pr?.branch) {
        const d = branchDiff(pr.branch, pr.base ?? "dev");
        if (d) return { ...base, pull_request: { url: pr.pr_url ?? null, ...d } };
      }
      const commits = recentCommits(task || handed ? 7 : 1, true);
      if (!commits.log.trim() && !task && !handed) return { ...base, skip: "No commits since the last review." };
      return { ...base, commits };
    }
    case "devops-sre":
      return { ...base, ...(await opsInput(db)) };
    case "customer-success": {
      const input = await customerSuccessInput(db);
      if (!input.bots.length && !task && !handed) return { ...base, skip: "No live assistant has open unanswered questions." };
      return { ...base, ...input };
    }
    case "followup-closer": {
      const input = await trialInput(db);
      if (!input.trial_workspaces.length && !task && !handed) return { ...base, skip: "No workspace is in a trial." };
      return { ...base, ...input };
    }
    default:
      throw new Error(`No snapshot for agent "${key}"`);
  }
}
