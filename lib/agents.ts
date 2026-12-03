// Botly's internal agent org (super admin only, never customer-facing).
//
// runtime "actions": a Claude Code agent (.claude/agents/<key>.md) run by GitHub Actions
//   (.github/workflows/agents.yml) on the founder's Claude Code subscription. It gets a redacted
//   snapshot, returns a report + proposed actions, and every action waits in the approval queue.
// runtime "sales": handled by the Sales agent's own pipeline (/app/admin/agents/sales).
// runtime "local": changes code, so it runs only in Claude Code on the founder's machine.

export type Department = "leadership" | "architecture" | "engineering" | "growth";
export type Cadence = "daily" | "weekly" | "monthly" | "manual";
export type Runtime = "actions" | "sales" | "local";

export type AgentDef = {
  key: string;
  name: string;
  department: Department;
  runtime: Runtime;
  cadence: Cadence; // default; the super admin can change it
  summary: string;
};

export const DEPARTMENTS: { key: Department; name: string }[] = [
  { key: "leadership", name: "Leadership & Strategy" },
  { key: "architecture", name: "Architecture & Design" },
  { key: "engineering", name: "Engineering, QA & Reliability" },
  { key: "growth", name: "Growth & Sales" },
];

export const AGENTS: AgentDef[] = [
  { key: "ceo-strategist", name: "CEO Strategist", department: "leadership", runtime: "actions", cadence: "weekly",
    summary: "Weekly memo from real metrics: what to build, defer or kill (RICE + AI cost per customer). Can propose GitHub issues." },
  { key: "cto-advisor", name: "CTO Advisor", department: "leadership", runtime: "actions", cadence: "monthly",
    summary: "Monthly audit of org isolation (RLS), widget size, latency and AI cost, read from the code." },
  { key: "bizdev-analyst", name: "BizDev Analyst", department: "leadership", runtime: "actions", cadence: "monthly",
    summary: "Competitor and vertical battlecards from public sources, priced in INR." },
  { key: "product-manager", name: "Product Manager", department: "leadership", runtime: "actions", cadence: "weekly",
    summary: "Turns unanswered questions, trial drop-offs and the CEO memo into one small PRD, proposed as a GitHub issue." },

  { key: "system-architect", name: "System Architect", department: "architecture", runtime: "actions", cadence: "manual",
    summary: "Writes an ADR (schema, RLS, retrieval, caching) for a change you ask about." },
  { key: "solution-architect", name: "Solution Architect", department: "architecture", runtime: "actions", cadence: "manual",
    summary: "Install guides for a customer's platform (WordPress, Shopify, Wix, GTM) and CSP/webhook notes." },
  { key: "ui-ux-designer", name: "UI/UX Designer", department: "architecture", runtime: "actions", cadence: "manual",
    summary: "Widget and dashboard design specs that fit the current widget code and size budget." },

  { key: "fullstack-dev", name: "Full-Stack Dev", department: "engineering", runtime: "local", cadence: "manual",
    summary: "Implements an approved issue on a branch. Runs in Claude Code on your machine; you open the PR." },
  { key: "qa-security-reviewer", name: "QA & Security Reviewer", department: "engineering", runtime: "actions", cadence: "daily",
    summary: "Reviews yesterday's commits for org data leaks, XSS, prompt injection and missing admin checks." },
  { key: "devops-sre", name: "DevOps & SRE", department: "engineering", runtime: "actions", cadence: "weekly",
    summary: "Weekly health check: deep health endpoint, cron results, error trends and a short runbook." },
  { key: "customer-success", name: "Customer Success", department: "engineering", runtime: "actions", cadence: "daily",
    summary: "Drafts answers to customers' unanswered questions from their own business profile. You approve each one." },

  { key: "lead-hunter", name: "Lead Hunter", department: "growth", runtime: "sales", cadence: "manual",
    summary: "Part of the Sales agent: Find (Google Maps) and Qualify (from the clinic's own website)." },
  { key: "demo-builder", name: "Demo Builder", department: "growth", runtime: "sales", cadence: "manual",
    summary: "Part of the Sales agent: builds a Botly demo from a prospect's website." },
  { key: "pitch-writer", name: "Pitch Writer", department: "growth", runtime: "sales", cadence: "manual",
    summary: "Part of the Sales agent: pitch drafts you send by hand." },
  { key: "followup-closer", name: "Trial Closer", department: "growth", runtime: "actions", cadence: "daily",
    summary: "Drafts day 1/3/7/12/14 messages for trial customers from their real usage. Drafts only: you send." },
  { key: "content-marketer", name: "Content Marketer", department: "growth", runtime: "actions", cadence: "weekly",
    summary: "LinkedIn posts and comparison-page drafts built only from real, aggregated Botly numbers." },
];

export const agentByKey = (key: string): AgentDef | undefined => AGENTS.find((a) => a.key === key);
export const SALES_HREF = "/app/admin/agents/sales";
export const agentHref = (a: AgentDef) => (a.runtime === "sales" ? SALES_HREF : `/app/admin/agents/${a.key}`);

/** Whether an agent with this cadence is due, given its last run (any status). */
export function isDue(cadence: Cadence, lastRunAt: Date | null, now = new Date()): boolean {
  if (cadence === "manual") return false;
  if (!lastRunAt) return true;
  const hours = (now.getTime() - lastRunAt.getTime()) / 3_600_000;
  // A little slack so a daily 07:00 run is not skipped when yesterday's ran at 07:05.
  const need = cadence === "daily" ? 20 : cadence === "weekly" ? 6 * 24 + 20 : 29 * 24;
  return hours >= need;
}
