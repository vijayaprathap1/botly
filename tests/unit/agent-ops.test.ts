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
