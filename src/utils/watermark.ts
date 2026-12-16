import { Capacitor, registerPlugin } from "@capacitor/core";
import { bakeVideoFilter } from "./bakeVideo";

/**
 * Downloads carry a watermark, like Instagram and TikTok: "PrimeGram" and the creator's @username in a corner.
 * On videos it starts at the top and moves to the bottom after a few seconds, so it can't simply be cropped off.
 */
export function drawWatermark(ctx: CanvasRenderingContext2D, w: number, h: number, username: string, low = true) {
  const side = Math.min(w, h);
  const big = Math.max(14, Math.round(side * 0.05));
  const small = Math.max(12, Math.round(big * 0.72));
  const pad = Math.round(side * 0.04);
  const user = username ? `@${username.replace(/^@/, "").slice(0, 30)}` : "";
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = Math.round(big * 0.35);
  ctx.shadowOffsetY = 1;
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${big}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const yBrand = low ? h - pad - (user ? small + Math.round(small * 0.4) : 0) : pad + big;
  ctx.fillText("PrimeGram", pad, yBrand);
  if (user) {
    ctx.font = `600 ${small}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(user, pad, yBrand + small + Math.round(small * 0.4));
  }
  ctx.restore();
}

const loadImage = (url: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });

/** A watermarked JPEG copy of a photo. */
export async function watermarkImage(blob: Blob, username: string): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext("2d");
    if (!ctx) return blob;
    ctx.drawImage(img, 0, 0);
    drawWatermark(ctx, c.width, c.height, username);
    return (await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.92))) ?? blob;
  } finally { URL.revokeObjectURL(url); }
}

/** A watermarked copy of a video (re-recorded with its sound). Null if this phone can't re-record it. */
export async function watermarkVideo(blob: Blob, username: string, onProgress?: (pct: number) => void): Promise<File | null> {
  const src = new File([blob], "download.mp4", { type: blob.type || "video/mp4" });
  const out = await bakeVideoFilter(src, "none", onProgress, {
    maxSide: 1280, bitrate: 4_000_000,
    overlay: (ctx, w, h, t) => drawWatermark(ctx, w, h, username, t >= 3),
  });
  return out === src ? null : out;
}

interface GalleryPublish { publish(o: { path: string; name: string; mime: string }): Promise<{ saved: boolean }> }
const GallerySave = registerPlugin<GalleryPublish>("Gallery");

const toBase64 = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1] ?? "");
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

/**
 * Saves a download. In the Android app (whose built-in browser can't download files) it goes to the phone's
 * gallery, in Pictures/Primegram or Movies/Primegram; elsewhere it's a normal browser download.
 */
export async function saveDownload(blob: Blob, name: string): Promise<"gallery" | "documents" | "browser"> {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    // Written in pieces, so a big video never has to cross into the app in one go.
    const CHUNK = 3 * 1024 * 1024; // a multiple of 3 bytes, so each piece is whole base64
    for (let at = 0; at < blob.size; at += CHUNK) {
      const data = await toBase64(blob.slice(at, at + CHUNK));
      if (at === 0) await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
      else await Filesystem.appendFile({ path: name, data, directory: Directory.Cache });
    }
    const { uri } = await Filesystem.getUri({ path: name, directory: Directory.Cache });
    try {
      await GallerySave.publish({ path: uri, name, mime: blob.type || (name.endsWith(".mp4") ? "video/mp4" : "image/jpeg") });
      return "gallery";
    } catch {
      // Older app versions have no gallery saver: keep a copy in Documents/Primegram instead.
      const { data } = await Filesystem.readFile({ path: name, directory: Directory.Cache });
      await Filesystem.writeFile({ path: `Primegram/${name}`, data, directory: Directory.Documents, recursive: true });
      return "documents";
    } finally {
      void Filesystem.deleteFile({ path: name, directory: Directory.Cache }).catch(() => undefined);
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return "browser";
}

/** Downloads a post's photo or video with the watermark, and says where it went. */
export async function downloadWithWatermark(url: string, kind: "image" | "video", username: string, base: string, onProgress?: (pct: number) => void) {
  const blob = await (await fetch(url)).blob();
  if (kind === "image") {
    const marked = await watermarkImage(blob, username);
    return saveDownload(marked, `${base}.jpg`);
  }
  const marked = await watermarkVideo(blob, username, onProgress);
  if (!marked) throw new Error("This phone can't add the watermark to this video");
  const ext = marked.type.includes("mp4") ? "mp4" : "webm";
  return saveDownload(marked, `${base}.${ext}`);
}

export const savedWhere = (w: "gallery" | "documents" | "browser") =>
  w === "gallery" ? "Saved to your gallery (Primegram album)" : w === "documents" ? "Saved to Documents/Primegram" : "Saved to your downloads";
