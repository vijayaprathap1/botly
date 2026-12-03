// The contract between a Claude Code agent and Botly: the agent writes agent-output/<key>.json
// in this shape and agents/runtime/cli.ts (report) validates it before anything is saved.
// Nothing in here is executed: proposed actions only enter the approval queue.

import { z } from "zod";

const title = z.string().trim().min(3).max(200);

export const KbAnswer = z.object({
  type: z.literal("kb_answer"),
  title,
  bot_id: z.string().uuid(),
  question_id: z.string().uuid(),
  question: z.string().trim().min(2).max(300),
  answer: z.string().trim().min(2).max(4000),
  source: z.string().trim().min(3).max(500), // where the fact came from (profile line, page URL)
});

export const MessageDraft = z.object({
  type: z.literal("message_draft"),
  title,
  org_id: z.string().uuid(),
  channel: z.enum(["email", "whatsapp"]),
  trial_day: z.number().int().min(0).max(60).optional(),
  subject: z.string().trim().max(200).optional(),
  body: z.string().trim().min(10).max(4000),
});

export const GithubIssue = z.object({
  type: z.literal("github_issue"),
  title,
  body: z.string().trim().min(10).max(20_000),
  labels: z.array(z.string().trim().min(1).max(40)).max(5).optional(),
});

export const Note = z.object({
  type: z.literal("note"),
  title,
  body: z.string().trim().min(1).max(8000),
});

export const ProposedAction = z.discriminatedUnion("type", [KbAnswer, MessageDraft, GithubIssue, Note]);
export type ProposedAction = z.infer<typeof ProposedAction>;
export type ActionType = ProposedAction["type"];

export const AgentOutput = z.object({
  summary: z.string().trim().min(3).max(400),
  report_markdown: z.string().max(60_000),
  actions: z.array(ProposedAction).max(30).default([]),
});
export type AgentOutput = z.infer<typeof AgentOutput>;

/** Text appended to every agent's task so the output always has the same shape. */
export const OUTPUT_INSTRUCTIONS = `
## Output (required)
Write ONE file, \`agent-output/result.json\`, and nothing else outside \`agent-output/\`:

\`\`\`json
{
  "summary": "one sentence the founder reads in the list",
  "report_markdown": "your full report in your output contract format",
  "actions": [ /* optional proposed actions, each waits for the founder's approval */ ]
}
\`\`\`

Allowed action shapes (anything else is rejected):
- {"type":"kb_answer","title":"…","bot_id":"<uuid from the snapshot>","question_id":"<uuid from the snapshot>","question":"…","answer":"…","source":"exact line or URL the fact came from"}
- {"type":"message_draft","title":"…","org_id":"<uuid from the snapshot>","channel":"email"|"whatsapp","trial_day":7,"subject":"…","body":"…"}
- {"type":"github_issue","title":"…","body":"markdown","labels":["agent"]}
- {"type":"note","title":"…","body":"…"}

Rules: use only ids that appear in the snapshot. Never invent facts, numbers, customers or quotes:
every number must come from the snapshot or the code. If the data is too thin to say something,
say so in the report instead of guessing. No action can send anything by itself.
`.trim();
