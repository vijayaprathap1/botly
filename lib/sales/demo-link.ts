// The Botly demo linked to a prospect: its public link, build status and whether the clinic opened it.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { demoUrl } from "@/lib/demo/service";

export type DemoLink = {
  id: string;
  url: string;
  status: "pending" | "copying" | "training" | "ready" | "failed" | "expired";
  progress: string | null;
  error: string | null;
  views: number;
  first_viewed_at: string | null;
  last_viewed_at: string | null;
  expires_at: string;
};

const COLS = "id, slug, status, progress, error, views, first_viewed_at, last_viewed_at, expires_at";
type Row = Omit<DemoLink, "url"> & { slug: string };
const toLink = (r: Row): DemoLink => ({ id: r.id, url: demoUrl(r.slug), status: r.status, progress: r.progress, error: r.error, views: r.views ?? 0, first_viewed_at: r.first_viewed_at, last_viewed_at: r.last_viewed_at, expires_at: r.expires_at });

export async function demoLinkFor(db: SupabaseClient, demoSiteId: string | null): Promise<DemoLink | null> {
  if (!demoSiteId) return null;
  const { data } = await db.from("demo_sites").select(COLS).eq("id", demoSiteId).maybeSingle();
  return data ? toLink(data as Row) : null;
}

/** Demo links for many prospects at once, keyed by demo_site_id. */
export async function demoLinks(db: SupabaseClient, ids: (string | null)[]): Promise<Map<string, DemoLink>> {
  const want = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!want.length) return new Map();
  const { data } = await db.from("demo_sites").select(COLS).in("id", want);
  return new Map(((data ?? []) as Row[]).map((r) => [r.id, toLink(r)]));
}
