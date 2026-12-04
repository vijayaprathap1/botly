/**
 * Live progress reporter for the agents workflow. Reads Claude Code's `--output-format
 * stream-json` from stdin, turns tool calls into short lines ("Reading lib/agents.ts") and
 * posts them every 2 seconds to /api/agents/progress with the run's one-time token. Also
 * writes the final result event to --exec-file (turns, duration) for the report step.
 *
 * It imports nothing from the app: the workflow runs a copy made before any agent edits code.
 * It never fails the run: if Botly cannot be reached, lines are dropped. It prints nothing
 * from the stream to the log.
 *
 *   claude -p … --output-format stream-json --verbose | npx tsx agents/runtime/progress.ts --exec-file f
 * Env: PROGRESS_URL, PROGRESS_TOKEN, RUN_ID (all optional: without them it only writes the exec file).
 */
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { describeTool } from "./describe-tool";

type ProgressEvent = { kind: "tool" | "text" | "status"; text: string };

const execFile = (() => {
  const i = process.argv.indexOf("--exec-file");
  return i > 0 ? process.argv[i + 1] : undefined;
})();
const url = process.env.PROGRESS_URL ?? "";
const token = process.env.PROGRESS_TOKEN ?? "";
const runId = process.env.RUN_ID ?? "";
const live = /^https:\/\//.test(url) && token.length > 20 && /^[0-9a-f-]{36}$/.test(runId);

let queue: ProgressEvent[] = [];
let sending: Promise<void> = Promise.resolve();
let failures = 0;

function flush() {
  if (!live || !queue.length || failures >= 5) { queue = []; return sending; }
  const batch = queue.splice(0, 50);
  sending = sending.then(async () => {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ run_id: runId, events: batch }),
        signal: AbortSignal.timeout(8000),
      });
      failures = r.ok ? 0 : failures + 1;
    } catch {
      failures++;
    }
  });
  return sending;
}
const timer = setInterval(() => void flush(), 2000);
const debug = process.env.PROGRESS_DEBUG === "1"; // print lines to stderr instead (local testing)
const push = (kind: ProgressEvent["kind"], text: string) => {
  if (!text.trim()) return;
  if (debug) process.stderr.write(`[${kind}] ${text.trim().slice(0, 300)}
`);
  queue.push({ kind, text: text.trim().slice(0, 300) });
};

type Block = { type: string; name?: string; input?: Record<string, unknown>; text?: string };
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
let result: Record<string, unknown> | null = null;

rl.on("line", (line) => {
  let ev: Record<string, unknown>;
  try {
    ev = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  if (ev.type === "system" && ev.subtype === "init") push("status", `Started (${String(ev.model ?? "model")})`);
  if (ev.type === "assistant") {
    const content = ((ev.message as { content?: Block[] } | undefined)?.content ?? []) as Block[];
    for (const b of content) {
      if (b.type === "tool_use" && b.name) push("tool", describeTool(b.name, b.input ?? {}, process.cwd()));
      else if (b.type === "text" && b.text) push("text", b.text.split("\n").find((l) => l.trim()) ?? "");
    }
  }
  if (ev.type === "result") {
    result = ev;
    const turns = typeof ev.num_turns === "number" ? `${ev.num_turns} turns` : "";
    push("status", ev.subtype === "success" ? `Finished${turns ? ` (${turns})` : ""}` : `Stopped: ${String(ev.subtype ?? "error").replace(/_/g, " ")}`);
  }
});

rl.on("close", async () => {
  clearInterval(timer);
  if (execFile) writeFileSync(execFile, JSON.stringify(result ? [result] : []));
  while (live && queue.length && failures < 5) await flush();
  await sending;
});
