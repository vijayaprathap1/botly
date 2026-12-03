import { getSession } from "@/lib/auth";
import { syncFindRun } from "@/lib/sales/runs";
import { getRun } from "@/lib/sales/store";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Polled by the Find page while a run is going: checks Apify and saves results when done. Super admin only. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Sign in first" }, { status: 401 });
  if (!session.isAdmin) return Response.json({ error: "Not allowed" }, { status: 403 });
  const { id } = await params;
  const db = supabaseAdmin();
  try {
    const run = (await getRun(db, id))?.kind === "find" ? await syncFindRun(db, id) : await getRun(db, id);
    if (!run) return Response.json({ error: "Run not found" }, { status: 404 });
    return Response.json({ id: run.id, status: run.status, progress_done: run.progress_done, progress_total: run.progress_total });
  } catch (e) {
    console.error("[sales] sync", e instanceof Error ? e.message : e);
    return Response.json({ error: e instanceof Error ? e.message : "Sync failed" }, { status: 500 });
  }
}
