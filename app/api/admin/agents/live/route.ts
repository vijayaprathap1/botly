import { getSession } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Polled by the Board every few seconds: running agent runs and their newest progress lines. Super admin only. */
export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ error: "Sign in first" }, { status: 401 });
  if (!session.isAdmin) return Response.json({ error: "Not allowed" }, { status: 403 });
  const db = supabaseAdmin();
  const { data: runs } = await db.from("agent_runs").select("id, agent_key, created_at, trigger, task_id, github_run_url").eq("status", "running").order("created_at");
  const ids = (runs ?? []).map((r) => r.id);
  const events = ids.length
    ? ((await db.from("agent_run_events").select("id, run_id, at, kind, text").in("run_id", ids).order("id", { ascending: false }).limit(60 * ids.length)).data ?? [])
    : [];
  const { count: queued } = await db.from("agent_tasks").select("id", { count: "exact", head: true }).eq("status", "queued");
  return Response.json(
    { now: new Date().toISOString(), queued: queued ?? 0, runs: (runs ?? []).map((r) => ({ ...r, events: events.filter((e) => e.run_id === r.id).slice(0, 60).reverse() })) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
