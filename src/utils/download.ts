import { toast } from "sonner";
import { saveDownload, savedWhere } from "@/utils/saveDownload";

/** How long the "Downloading…" notice stays before it gets out of the way and the save carries on in the background. */
export const DOWNLOAD_NOTICE_MS = 2000;

const EXT_BY_TYPE: Record<string, string> = {
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/x-m4v": "m4v",
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
};

/** File extension for a downloaded file: from its type, else its link, else a sensible default. */
export function extensionFor(type: string, url: string, kind: "image" | "video") {
  const byType = EXT_BY_TYPE[type.split(";")[0].trim().toLowerCase()];
  if (byType) return byType;
  const byUrl = /\.(mp4|webm|mov|m4v|jpe?g|png|webp|gif)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase();
  if (byUrl) return byUrl === "jpeg" ? "jpg" : byUrl;
  return kind === "video" ? "mp4" : "jpg";
}

/** Saves a post's photo or video exactly as it was uploaded (no re-encoding, so it is quick), and says where it went. */
export async function downloadMedia(url: string, kind: "image" | "video", base: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  return saveDownload(blob, `${base}.${extensionFor(blob.type, url, kind)}`);
}

/**
 * Starts a download without making the person wait for it: "Downloading…" shows for a moment, then hides while the
 * file finishes in the background. A short note appears when it is saved, or if it failed.
 */
export function runDownload(work: () => Promise<"gallery" | "documents" | "browser">, failMessage: string) {
  const id = toast.loading("Downloading…");
  let hidden = false;
  const timer = setTimeout(() => { hidden = true; toast.dismiss(id); }, DOWNLOAD_NOTICE_MS);
  void work().then(
    (where) => { clearTimeout(timer); toast.success(savedWhere(where), hidden ? undefined : { id }); },
    (e) => { clearTimeout(timer); toast.error(e instanceof Error && e.message ? e.message : failMessage, hidden ? undefined : { id }); },
  );
}
