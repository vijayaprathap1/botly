"use client";
import { useRef, useState, useTransition } from "react";
import { removeBotAvatar, uploadBotAvatar, type AvatarState } from "@/app/app/avatar-actions";
import { btn, inputClass, Notice } from "@/components/ui";

const MAX_INPUT_BYTES = 5 * 1024 * 1024;
const SIZE = 256;

/** Center-crops the picked image to a square and shrinks it to 256px (WebP, or PNG as a fallback). */
async function toSquareIcon(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bmp.close?.();
  const encode = (type: string, q?: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, q));
  const webp = await encode("image/webp", 0.9);
  if (webp && webp.type === "image/webp") return webp;
  const png = await encode("image/png");
  if (!png) throw new Error("encode failed");
  return png;
}

/**
 * The chatbot icon: upload (saved straight away), remove, or paste an https URL. The current
 * value is posted with the settings form as `avatar_url`, so saving other settings keeps it.
 */
export function AvatarField({ botId, value, onChange, initial }: { botId: string; value: string; onChange: (url: string) => void; initial: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<AvatarState>(null);
  const [showUrl, setShowUrl] = useState(() => Boolean(value) && !value.includes("/api/avatar/"));
  const [broken, setBroken] = useState(false);

  const apply = (r: AvatarState) => {
    setResult(r);
    if (r?.ok && r.url !== undefined) {
      setBroken(false);
      onChange(r.url ?? "");
    }
  };

  const pick = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return setResult({ error: "Use a PNG, JPG or WebP image." });
    if (file.size > MAX_INPUT_BYTES) return setResult({ error: "That image is over 5 MB. Choose a smaller one." });
    startTransition(async () => {
      let icon: Blob;
      try {
        icon = await toSquareIcon(file);
      } catch {
        setResult({ error: "Couldn't read that image. Try a different PNG or JPG." });
        return;
      }
      const form = new FormData();
      form.set("file", icon, icon.type === "image/webp" ? "icon.webp" : "icon.png");
      try {
        apply(await uploadBotAvatar(botId, null, form));
      } catch {
        setResult({ error: "Upload failed. Check your connection and try again." });
      }
    });
  };

  const remove = () =>
    startTransition(async () => {
      try {
        apply(await removeBotAvatar(botId));
      } catch {
        setResult({ error: "Couldn't remove the icon. Try again." });
      }
    });

  const showImg = Boolean(value) && !broken;
  return (
    <div className="sm:col-span-2">
      <span className="mb-1 block text-sm font-medium">Chatbot icon</span>
      <input type="hidden" name="avatar_url" value={value} />
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-14 w-14 flex-none items-center justify-center overflow-hidden rounded-full border border-zinc-200 bg-[#FFF8EE] text-xl font-semibold text-zinc-900" aria-hidden>
          {showImg ? <img src={value} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} /> : initial}
        </span>
        <div className="grid gap-1.5">
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn.secondary} disabled={pending} onClick={() => fileRef.current?.click()}>
              {pending ? "Saving…" : value ? "Change image" : "Upload image"}
            </button>
            {value ? (
              <button type="button" className={btn.ghost} disabled={pending} onClick={remove}>
                Remove
              </button>
            ) : null}
          </div>
          <p className="text-xs text-zinc-500">Square PNG, JPG or WebP. Shown on the chat bubble and next to replies.</p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          aria-label="Chatbot icon image"
          data-testid="avatar-file"
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {result?.error ? (
        <div className="mt-2">
          <Notice tone="red">{result.error}</Notice>
        </div>
      ) : result?.message ? (
        <p role="status" className="mt-2 text-xs text-emerald-700">
          {result.message}
        </p>
      ) : null}
      <div className="mt-2">
        {showUrl ? (
          <label className="grid gap-1 text-xs text-zinc-600" htmlFor="avatar_url_input">
            Image URL (https). Save settings to apply.
            <input
              id="avatar_url_input"
              type="url"
              placeholder="https://example.com/logo.png"
              value={value.includes("/api/avatar/") ? "" : value}
              onChange={(e) => {
                setBroken(false);
                onChange(e.target.value.trim());
              }}
              className={inputClass}
            />
          </label>
        ) : (
          <button type="button" className="text-xs font-medium text-zinc-600 underline underline-offset-2 hover:text-zinc-900" onClick={() => setShowUrl(true)}>
            Or use an image URL
          </button>
        )}
      </div>
    </div>
  );
}
