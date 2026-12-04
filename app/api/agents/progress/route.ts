import { z } from "zod";
import { appendProgress } from "@/lib/agent-ops/progress";
import { PostgresRateLimiter } from "@/lib/security/rate-limit";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 64 * 1024;

const Body = z.object({
  run_id: z.string().uuid(),
  events: z.array(z.object({ kind: z.enum(["tool", "text", "status"]), text: z.string().max(2000) })).min(1).max(50),
});

/**
 * Live progress from the agents workflow (GitHub Actions). Authorised by a token that is valid
 * for one running run only (its hash is in agent_runs.meta); it can only append short lines.
 */
export async function POST(req: Request) {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "Bad request" }, { status: 400 });
  // The reporter sends at most 50 short lines every 2 seconds; refuse anything far bigger unread.
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return Response.json({ error: "Too large" }, { status: 413 });
  const raw = await req.text().catch(() => "");
  if (raw.length > MAX_BODY) return Response.json({ error: "Too large" }, { status: 413 });
  let json: unknown = null;
  try { json = JSON.parse(raw); } catch {}
  const parsed = Body.safeParse(json);
  if (!parsed.success) return Response.json({ error: "Bad request" }, { status: 400 });
  const db = supabaseAdmin();
  // GitHub runners share IPs, so the per-IP cap is generous; per run it matches the reporter's pace.
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || "unknown";
  const limiter = new PostgresRateLimiter(db);
  const [byIp, byRun] = await Promise.all([
    limiter.hit(`agents:progress:ip:${ip}`, 240, 60),
    limiter.hit(`agents:progress:run:${parsed.data.run_id}`, 90, 60),
  ]);
  if (!byIp.allowed || !byRun.allowed) return Response.json({ error: "Slow down" }, { status: 429 });
  try {
    const saved = await appendProgress(db, parsed.data.run_id, token, parsed.data.events);
    return Response.json({ saved });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "forbidden") return Response.json({ error: "Not allowed" }, { status: 403 });
    console.error("[agents/progress]", msg);
    return Response.json({ error: "Could not save" }, { status: 500 });
  }
}
