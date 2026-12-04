import { z } from "zod";
import { appendProgress } from "@/lib/agent-ops/progress";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!token || !parsed.success) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    const saved = await appendProgress(supabaseAdmin(), parsed.data.run_id, token, parsed.data.events);
    return Response.json({ saved });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "forbidden") return Response.json({ error: "Not allowed" }, { status: 403 });
    console.error("[agents/progress]", msg);
    return Response.json({ error: "Could not save" }, { status: 500 });
  }
}
