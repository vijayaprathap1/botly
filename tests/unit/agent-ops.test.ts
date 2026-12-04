import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENTS, isDue } from "@/lib/agents";
import { AgentOutput } from "@/lib/agent-ops/output";
import { redact } from "@/lib/agent-ops/snapshot";

const id = "00000000-0000-4000-8000-000000000001";

describe("agent registry", () => {
  it("has a prompt file for every agent that runs in GitHub Actions or locally", () => {
    const files = new Set(readdirSync(".claude/agents").map((f) => f.replace(/\.md$/, "")));
    for (const a of AGENTS.filter((x) => x.runtime !== "sales")) expect(files.has(a.key), a.key).toBe(true);
  });
  it("never lets a scheduled agent declare shell or edit tools", () => {
    for (const a of AGENTS.filter((x) => x.runtime === "actions")) {
      const fm = readFileSync(`.claude/agents/${a.key}.md`, "utf8").split("---")[1] ?? "";
      expect(fm, a.key).not.toMatch(/\b(Bash|Edit)\b/);
    }
  });
});

describe("isDue", () => {
  const now = new Date("2026-12-04T01:30:00Z");
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
  it("runs when never run, never for manual", () => {
    expect(isDue("daily", null, now)).toBe(true);
    expect(isDue("manual", null, now)).toBe(false);
  });
  it("tolerates a few minutes of drift", () => {
    expect(isDue("daily", ago(23.9), now)).toBe(true);
    expect(isDue("daily", ago(5), now)).toBe(false);
    expect(isDue("weekly", ago(6 * 24 + 23), now)).toBe(true);
    expect(isDue("weekly", ago(3 * 24), now)).toBe(false);
    expect(isDue("monthly", ago(29 * 24 + 1), now)).toBe(true);
  });
});

describe("AgentOutput", () => {
  it("accepts a valid result", () => {
    const r = AgentOutput.safeParse({
      summary: "Two answers drafted",
      report_markdown: "# Knowledge review",
      actions: [{ type: "kb_answer", title: "Sunday hours", bot_id: id, question_id: id, question: "Open Sunday?", answer: "Yes, 10 to 2.", source: "Profile: Sunday 10am-2pm" }],
    });
    expect(r.success).toBe(true);
  });
  it("rejects unknown action types and bad ids", () => {
    expect(AgentOutput.safeParse({ summary: "x x x", report_markdown: "", actions: [{ type: "send_email", title: "Hi there" }] }).success).toBe(false);
    expect(AgentOutput.safeParse({ summary: "x x x", report_markdown: "", actions: [{ type: "message_draft", title: "Day 3", org_id: "nope", channel: "email", body: "Hello there friend" }] }).success).toBe(false);
  });
});

describe("redact", () => {
  it("masks emails and phone numbers", () => {
    expect(redact("call me on +91 98765 43210 or a.b@x.in")).toBe("call me on [phone] or [email]");
    expect(redact("price for 2 teeth?")).toBe("price for 2 teeth?");
  });
});

describe("agent team", () => {
  it("only hands work along the allowed paths", async () => {
    const { handoffProblem } = await import("@/lib/agent-ops/tasks");
    const on = () => true;
    expect(handoffProblem({ from: "ceo-strategist", to: "product-manager", parentDepth: 0, chainPairs: new Set(), enabled: on })).toBeNull();
    expect(handoffProblem({ from: "customer-success", to: "fullstack-dev", parentDepth: 0, chainPairs: new Set(), enabled: on })).toMatch(/may not/);
    expect(handoffProblem({ from: "product-manager", to: "ui-ux-designer", parentDepth: 0, chainPairs: new Set(), enabled: () => false })).toMatch(/switched off/);
  });
  it("stops long chains and ping-pong", async () => {
    const { handoffProblem, MAX_DEPTH } = await import("@/lib/agent-ops/tasks");
    const on = () => true;
    expect(handoffProblem({ from: "ceo-strategist", to: "product-manager", parentDepth: MAX_DEPTH, chainPairs: new Set(), enabled: on })).toMatch(/steps long/);
    expect(handoffProblem({ from: "qa-security-reviewer", to: "fullstack-dev", parentDepth: 1, chainPairs: new Set(["qa-security-reviewer>fullstack-dev"]), enabled: on })).toMatch(/already/);
  });
  it("lets QA start a build only to fix a pull request the builder opened", async () => {
    const { handoffProblem } = await import("@/lib/agent-ops/tasks");
    const h = { from: "qa-security-reviewer", to: "fullstack-dev", parentDepth: 1, chainPairs: new Set<string>(), enabled: () => true };
    expect(handoffProblem({ ...h, parentContext: null })).toMatch(/only takes fixes/); // scheduled commit review
    expect(handoffProblem({ ...h, parentContext: { branch: "main", pr_url: "https://github.com/x/y/pull/1" } })).toMatch(/only takes fixes/);
    expect(handoffProblem({ ...h, parentContext: { branch: "agent/12-fix", pr_url: "https://github.com/x/y/pull/1" } })).toBeNull();
  });
  it("never lets an agent hand work to the builder except QA", async () => {
    const { HANDOFFS } = await import("@/lib/agents");
    for (const [from, to] of Object.entries(HANDOFFS)) if (from !== "qa-security-reviewer") expect(to, from).not.toContain("fullstack-dev");
    for (const to of Object.values(HANDOFFS).flat()) expect(AGENTS.find((a) => a.key === to)?.runtime, to).not.toBe("sales");
  });
  it("accepts a handoff in the output contract", () => {
    expect(AgentOutput.safeParse({ summary: "Memo done", report_markdown: "#", actions: [{ type: "handoff", title: "PRD for after-hours", to_agent: "product-manager", brief: "Write a PRD for after-hours lead capture: 40% of leads arrive 8pm-8am." }] }).success).toBe(true);
    expect(AgentOutput.safeParse({ summary: "Memo done", report_markdown: "#", actions: [{ type: "handoff", title: "PRD", to_agent: "Bad Agent", brief: "short" }] }).success).toBe(false);
  });
  it("computes the IST day start", async () => {
    const { istDayStart } = await import("@/lib/agent-ops/tasks");
    expect(istDayStart(new Date("2026-12-04T01:30:00Z"))).toBe("2026-12-03T18:30:00.000Z");
    expect(istDayStart(new Date("2026-12-03T19:00:00Z"))).toBe("2026-12-03T18:30:00.000Z");
  });
  it("writes a digest", async () => {
    const { digestLines } = await import("@/lib/agent-ops/digest");
    const lines = digestLines({ since: "", done: [{ agent: "CEO Strategist", summary: "Memo" }], failed: [], handoffs: [{ from: "CEO Strategist", to: "Product Manager", title: "PRD", status: "queued" }], prs: [], waiting: [{ title: "Sunday hours", type: "kb_answer" }], queued: 1, running: 0 });
    expect(lines[0]).toContain("1 runs finished");
    expect(lines.join("\n")).toContain("Sunday hours (kb answer)");
  });
});

describe("live progress", () => {
  it("describes tool calls with paths relative to the checkout", async () => {
    const { describeTool } = await import("@/lib/agent-ops/progress");
    expect(describeTool("Read", { file_path: "/home/runner/work/botly/botly/lib/agents.ts" }, "/home/runner/work/botly/botly")).toBe("Reading lib/agents.ts");
    const win = (...parts: string[]) => parts.join("\\");
    expect(describeTool("Read", { file_path: win("C:", "Users", "x", "botly", "lib", "a.ts") }, win("C:", "Users", "x", "botly"))).toBe("Reading lib/a.ts");
    expect(describeTool("Grep", { pattern: "requireAdmin" }, "/r")).toBe("Searching for “requireAdmin”");
  });
  it("accepts only the run's own token", async () => {
    const { hashToken, newProgressToken, tokenMatches } = await import("@/lib/agent-ops/progress");
    const t = newProgressToken();
    expect(tokenMatches(t, hashToken(t))).toBe(true);
    expect(tokenMatches(newProgressToken(), hashToken(t))).toBe(false);
    expect(tokenMatches(t, undefined)).toBe(false);
    expect(tokenMatches("", hashToken(""))).toBe(false);
  });
});
