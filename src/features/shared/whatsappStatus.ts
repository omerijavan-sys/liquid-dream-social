import { toast } from "sonner";
import { trackEvent } from "@/utils/telemetry";
import { INVITE_ORIGIN } from "@/features/referrals/referral";
import { AuroraDevice, deviceAvailable } from "@/services/AuroraDevice";

/**
 * "Share to WhatsApp Status" for video posts.
 * The video itself goes to WhatsApp through the system share sheet (Android shows WhatsApp > My Status), with this caption:
 *   ▶ View on Primegram / @username / <public post link>
 * When the file can't be shared (browser can't share files, video too big, the video host blocks CORS) the same caption
 * goes out as a WhatsApp link message instead, and the person is always told what happened.
 */

/** Public address of a post. Always the real domain (never localhost / an app-internal origin) so crawlers and friends can open it. */
export const postUrl = (id: string): string => `${INVITE_ORIGIN}/post/${id}`;

export const statusCaption = (username: string | null | undefined, id: string): string =>
  ["▶ View on Primegram", username ? `@${username.replace(/^@/, "")}` : "", postUrl(id)].filter(Boolean).join("\n");

/** Videos above this are shared as a link: the whole file is held in memory, and WhatsApp trims Status clips anyway. */
export const MAX_STATUS_VIDEO_BYTES = 50 * 1024 * 1024;

const waLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
const openWaLink = (text: string) => { if (!window.open(waLink(text), "_blank", "noopener")) window.location.href = waLink(text); };

class Fallback extends Error {}

// A prepared video is kept, so if the browser asks for a fresh tap after a long download, the second tap is instant.
const prepared = new Map<string, File>();

const fetchVideo = async (id: string, url: string, onProgress?: (pct: number) => void): Promise<File> => {
  const hit = prepared.get(id);
  if (hit) return hit;
  let res: Response;
  try { res = await fetch(url, { mode: "cors" }); } catch { throw new Fallback("The video host doesn't allow sharing the file directly (CORS)."); }
  if (!res.ok) throw new Fallback(`Couldn't download the video (HTTP ${res.status}).`);
  const len = Number(res.headers.get("content-length") || 0);
  if (len > MAX_STATUS_VIDEO_BYTES) throw new Fallback(`This video is too large to share as a file (${Math.round(len / 1048576)} MB, max ${MAX_STATUS_VIDEO_BYTES / 1048576} MB).`);
  let blob: Blob;
  if (res.body && len > 0) {
    const reader = res.body.getReader(); const parts: Uint8Array[] = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      if (got > MAX_STATUS_VIDEO_BYTES) { void reader.cancel(); throw new Fallback("This video is too large to share as a file."); }
      onProgress?.(Math.min(99, Math.round((got / len) * 100)));
    }
    blob = new Blob(parts as BlobPart[], { type: res.headers.get("content-type") || "video/mp4" });
  } else {
    blob = await res.blob();
    if (blob.size > MAX_STATUS_VIDEO_BYTES) throw new Fallback("This video is too large to share as a file.");
  }
  const type = blob.type.startsWith("video/") ? blob.type : "video/mp4";
  const file = new File([blob], `primegram-${id.slice(0, 8)}.${type.includes("webm") ? "webm" : "mp4"}`, { type });
  prepared.set(id, file);
  if (prepared.size > 3) prepared.delete(prepared.keys().next().value as string);
  return file;
};

export async function shareVideoToWhatsAppStatus(o: { id: string; url: string; username?: string | null; caption?: string | null }): Promise<void> {
  trackEvent("share_wa_status_video");
  const text = statusCaption(o.username, o.id);
  const tid = toast.loading("Preparing video for WhatsApp…");
  const linkOnly = (why: string) => {
    toast.error(`${why} Sharing the link to WhatsApp instead.`, { id: tid, duration: 6000 });
    openWaLink(text);
  };
  try {
    if (deviceAvailable()) {
      // Android app: the native side downloads the video and hands it to WhatsApp
      const r = await AuroraDevice.shareFile({ url: o.url, name: `primegram-${o.id.slice(0, 8)}.mp4`, mime: "video/mp4", text, app: "whatsapp" });
      if (!r.ok) throw new Fallback(r.message || "WhatsApp couldn't take the video.");
      toast.dismiss(tid);
      return;
    }
    if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") throw new Fallback("This browser can't share video files.");
    const file = await fetchVideo(o.id, o.url, (p) => toast.loading(`Preparing video for WhatsApp… ${p}%`, { id: tid }));
    if (!navigator.canShare({ files: [file] })) throw new Fallback("This browser can't share this kind of video file.");
    toast.dismiss(tid);
    await navigator.share({ files: [file], title: "Primegram", text });
  } catch (e) {
    const err = e as Error;
    if (err.name === "AbortError") { toast.dismiss(tid); return; } // person closed the share sheet
    if (err.name === "NotAllowedError" && prepared.has(o.id)) { // tap expired during a long download: file is ready now
      toast.success("Video ready. Tap Share to WhatsApp Status again.", { id: tid, duration: 6000 });
      return;
    }
    linkOnly(e instanceof Fallback ? err.message : "Couldn't prepare the video for sharing.");
  }
}
