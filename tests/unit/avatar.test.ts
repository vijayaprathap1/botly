import { describe, expect, it } from "vitest";
import { AVATAR_MAX_BYTES, avatarProblem, avatarRouteUrl, avatarVersion, isOwnAvatarUrl, sniffImageType } from "@/lib/avatar";

const bytes = (...v: number[]) => new Uint8Array([...v, ...new Array(16).fill(0)]);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0);
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50);
const text = (s: string) => new TextEncoder().encode(s);

const BOT = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";
const APP = "https://botly.in";

describe("chatbot icon uploads", () => {
  it("recognises PNG, JPEG and WebP by their bytes", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(WEBP)).toBe("image/webp");
  });

  it("refuses SVG, HTML, GIF and RIFF files that aren't WebP", () => {
    expect(sniffImageType(text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(sniffImageType(text("<!doctype html><script>alert(1)</script>"))).toBeNull();
    expect(sniffImageType(text("GIF89a......"))).toBeNull();
    expect(sniffImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45))).toBeNull(); // WAVE
    expect(sniffImageType(new Uint8Array([0x89, 0x50]))).toBeNull();
  });

  it("explains empty, oversized and wrong-type uploads", () => {
    expect(avatarProblem(new Uint8Array())).toMatch(/choose/i);
    const big = new Uint8Array(AVATAR_MAX_BYTES + 1);
    big.set(PNG);
    expect(avatarProblem(big)).toMatch(/too large/i);
    expect(avatarProblem(text("<svg/>"))).toMatch(/PNG, JPG or WebP/);
    expect(avatarProblem(PNG)).toBeNull();
  });

  it("builds a versioned URL on Botly's host and recognises only this bot's own", () => {
    const sha = "abcdef0123456789".repeat(4);
    const url = avatarRouteUrl(BOT, sha, APP);
    expect(url).toBe(`${APP}/api/avatar/${BOT}?v=${avatarVersion(sha)}`);
    expect(avatarVersion(sha)).toHaveLength(12);
    expect(isOwnAvatarUrl(url, BOT, APP)).toBe(true);
    expect(isOwnAvatarUrl(url, OTHER, APP)).toBe(false);
    expect(isOwnAvatarUrl(`https://evil.example/api/avatar/${BOT}?v=1`, BOT, APP)).toBe(false);
    expect(isOwnAvatarUrl("https://cdn.example.com/logo.png", BOT, APP)).toBe(false);
    expect(isOwnAvatarUrl("not a url", BOT, APP)).toBe(false);
    expect(isOwnAvatarUrl(null, BOT, APP)).toBe(false);
    expect(isOwnAvatarUrl(`http://localhost:3000/api/avatar/${BOT}?v=x`, BOT, "http://localhost:3000")).toBe(true);
  });
});
