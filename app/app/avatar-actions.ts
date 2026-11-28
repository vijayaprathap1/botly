"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/app/app/actions";
import { avatarProblem, avatarRouteUrl, sniffImageType } from "@/lib/avatar";
import { requireBotEditor } from "@/lib/bot-access";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type AvatarState = (NonNullable<ActionState> & { url?: string | null }) | null;

const uuid = z.string().uuid();

/** Sets branding.avatar_url, keeping the other branding keys. Returns an error message or null. */
async function setAvatarUrl(botId: string, url: string | null): Promise<string | null> {
  const db = supabaseAdmin();
  const { data, error } = await db.from("bots").select("branding").eq("id", botId).single();
  if (error || !data) return error?.message ?? "Assistant not found";
  const branding = { ...((data.branding as Record<string, unknown> | null) ?? {}), avatar_url: url };
  const { error: e2 } = await db.from("bots").update({ branding }).eq("id", botId);
  return e2?.message ?? null;
}

/** Saves an uploaded chatbot icon (already resized in the browser) and points the bot at it. */
export async function uploadBotAvatar(botId: string, _: AvatarState, form: FormData): Promise<AvatarState> {
  if (!uuid.safeParse(botId).success) return { error: "Bad bot id" };
  await requireBotEditor(botId);
  const file = form.get("file");
  if (!(file instanceof Blob)) return { error: "Choose an image to upload." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const problem = avatarProblem(bytes);
  if (problem) return { error: problem };
  const mime = sniffImageType(bytes)!;
  const sha = createHash("sha256").update(bytes).digest("hex");

  const { error } = await supabaseAdmin()
    .from("bot_avatars")
    .upsert({ bot_id: botId, mime, data_b64: Buffer.from(bytes).toString("base64"), sha, updated_at: new Date().toISOString() });
  if (error) return { error: error.message };
  const url = avatarRouteUrl(botId, sha);
  const e2 = await setAvatarUrl(botId, url);
  if (e2) return { error: e2 };
  revalidatePath(`/app/bots/${botId}`, "layout");
  return { ok: true, message: "Icon updated. It shows on your website within a minute.", url };
}

/** Removes the icon: the widget goes back to the business initial. */
export async function removeBotAvatar(botId: string): Promise<AvatarState> {
  if (!uuid.safeParse(botId).success) return { error: "Bad bot id" };
  await requireBotEditor(botId);
  const { error } = await supabaseAdmin().from("bot_avatars").delete().eq("bot_id", botId);
  if (error) return { error: error.message };
  const e2 = await setAvatarUrl(botId, null);
  if (e2) return { error: e2 };
  revalidatePath(`/app/bots/${botId}`, "layout");
  return { ok: true, message: "Icon removed.", url: null };
}
