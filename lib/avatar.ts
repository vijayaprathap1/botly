import { config } from "./config";

/** Uploaded chatbot icons: limits, type sniffing and the public URL they are served from. */
export const AVATAR_MAX_BYTES = 256 * 1024;
export const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type AvatarType = (typeof AVATAR_TYPES)[number];

/**
 * The real image type from the file's first bytes (the browser-sent MIME isn't trusted).
 * Only PNG, JPEG and WebP pass: SVG, HTML and anything else that could run script is refused.
 */
export function sniffImageType(b: Uint8Array): AvatarType | null {
  const at = (i: number, ...v: number[]) => b.length >= i + v.length && v.every((x, k) => b[i + k] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp"; // RIFF....WEBP
  return null;
}

/** Why an upload is refused, or null when it is fine. */
export function avatarProblem(b: Uint8Array): string | null {
  if (!b.length) return "Choose an image to upload.";
  if (b.length > AVATAR_MAX_BYTES) return "That image is too large. Use one under 256 KB.";
  if (!sniffImageType(b)) return "Use a PNG, JPG or WebP image.";
  return null;
}

/** Cache-busting version: changes with every new image, so the route can be cached for good. */
export const avatarVersion = (sha: string) => sha.slice(0, 12);

export const avatarPath = (botId: string) => `/api/avatar/${botId}`;

export function avatarRouteUrl(botId: string, sha: string, appUrl = config.appUrl): string {
  return `${appUrl}${avatarPath(botId)}?v=${avatarVersion(sha)}`;
}

/** True when `url` is this bot's own uploaded-icon URL (on Botly's host, for this bot id). */
export function isOwnAvatarUrl(url: string | null | undefined, botId: string, appUrl = config.appUrl): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.origin === new URL(appUrl).origin && u.pathname === avatarPath(botId);
  } catch {
    return false;
  }
}
