import { z } from "zod";
import { avatarVersion } from "@/lib/avatar";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuid = z.string().uuid();

/**
 * Public chatbot icon, loaded by the widget on customers' sites. Only PNG/JPEG/WebP are ever
 * stored (checked by magic bytes on upload), and the headers stop anything running from it.
 * The URL carries ?v=<sha prefix>: a matching request is cached for good, and a new upload
 * gets a new URL.
 */
export async function GET(req: Request, { params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  if (!uuid.safeParse(botId).success) return new Response("Not found", { status: 404 });
  const { data, error } = await supabaseAdmin().from("bot_avatars").select("mime, data_b64, sha").eq("bot_id", botId).maybeSingle();
  if (error) {
    console.error("[api/avatar]", error.message);
    return new Response("Unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!data) return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });

  const v = new URL(req.url).searchParams.get("v");
  const body = Buffer.from(data.data_b64 as string, "base64");
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": data.mime as string,
      "Content-Length": String(body.length),
      "Cache-Control": v && v === avatarVersion(data.sha as string) ? "public, max-age=31536000, immutable" : "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
