// Live progress of an agent run. The prepare step (service role) makes a random token for the
// run and stores only its hash; the reporter in the workflow sends progress lines with it to
// /api/agents/progress. The token can only append short lines to that one running run.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export const MAX_EVENTS_PER_RUN = 400;
export const MAX_TEXT = 300;

export const newProgressToken = () => randomBytes(24).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export function tokenMatches(token: string, hash: unknown): boolean {
  if (typeof hash !== "string" || hash.length !== 64 || !token) return false;
  const a = Buffer.from(hashToken(token), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export type ProgressEvent = { kind: "tool" | "text" | "status"; text: string };

/** One readable line for a Claude Code tool call (paths only, no file contents). */
export function describeTool(name: string, input: Record<string, unknown>, root = ""): string {
  const s = (k: string) => (typeof input[k] === "string" ? String(input[k]) : "");
  const base = root.replace(/\\/g, "/").replace(/\/+$/, "");
  const short = (p: string) => {
    const f = p.replace(/\\/g, "/");
    return base && f.toLowerCase().startsWith(`${base.toLowerCase()}/`) ? f.slice(base.length + 1) : f;
  };
  switch (name) {
    case "Read": return `Reading ${short(s("file_path"))}`;
    case "Write": return `Writing ${short(s("file_path"))}`;
    case "Edit":
    case "MultiEdit": return `Editing ${short(s("file_path"))}`;
    case "Grep": return `Searching for “${s("pattern").slice(0, 80)}”${s("path") ? ` in ${short(s("path"))}` : ""}`;
    case "Glob": return `Listing ${s("pattern").slice(0, 80)}`;
    case "WebSearch": return `Searching the web: ${s("query").slice(0, 120)}`;
    case "WebFetch": return `Opening ${s("url").slice(0, 160)}`;
    case "Bash": return `Running ${s("command").slice(0, 120)}`;
    case "TodoWrite": return "Updating its plan";
    default: return `Using ${name}`;
  }
}

/** Appends events to a running run after checking its token. Returns how many were saved. */
export async function appendProgress(db: SupabaseClient, runId: string, token: string, events: ProgressEvent[]): Promise<number> {
  const { data: run } = await db.from("agent_runs").select("status, meta").eq("id", runId).maybeSingle();
  if (!run || !tokenMatches(token, (run.meta as Record<string, unknown> | null)?.progress_token_hash)) throw new Error("forbidden");
  if (run.status !== "running") return 0;
  const { count } = await db.from("agent_run_events").select("id", { count: "exact", head: true }).eq("run_id", runId);
  const room = MAX_EVENTS_PER_RUN - (count ?? 0);
  if (room <= 0) return 0;
  const rows = events.slice(0, Math.min(room, 50)).map((e) => ({ run_id: runId, kind: e.kind, text: e.text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT) })).filter((r) => r.text);
  if (!rows.length) return 0;
  const { error } = await db.from("agent_run_events").insert(rows);
  if (error) throw new Error(error.message);
  return rows.length;
}
