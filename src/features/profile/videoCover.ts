/**
 * Video profile covers (Premium Pro and up): the member picks a video, keeps up to 10 seconds of it,
 * and only that short, silent clip is uploaded and played behind their profile header.
 */

/** Longest clip a cover can be, in seconds. */
export const MAX_COVER_SECONDS = 10;
/** Shortest clip worth looping. */
export const MIN_COVER_SECONDS = 1;
/** Premium level that unlocks video covers (2 = Pro). */
export const VIDEO_COVER_LEVEL = 2;
/** Longest side of the uploaded clip. The cover is a banner, so 960px is plenty and keeps it light on data. */
export const COVER_VIDEO_SIDE = 960;
/** Frame rate cap for the clip. */
export const COVER_FPS = 30;
/** A finished clip bigger than this is refused (a 10s 960px clip is normally 2 to 6 MB). */
export const MAX_COVER_BYTES = 20 * 1024 * 1024;
/** Biggest video someone can pick to cut from. Only the part they keep is uploaded. */
export const MAX_SOURCE_BYTES = 2 * 1024 * 1024 * 1024;

export type CoverRange = { start: number; end: number };

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Keeps a chosen [start, end] inside the video and between MIN and MAX_COVER_SECONDS long.
 * `moved` says which edge the person is dragging, so the other edge is the one that gives way.
 */
export function clampCoverRange(range: CoverRange, duration: number, moved: "start" | "end" | "both" = "both"): CoverRange {
  const d = Math.max(0, duration || 0);
  if (d <= 0) return { start: 0, end: 0 };
  const maxLen = Math.min(MAX_COVER_SECONDS, d);
  const minLen = Math.min(MIN_COVER_SECONDS, d);
  let { start, end } = range;
  if (!Number.isFinite(start)) start = 0;
  if (!Number.isFinite(end)) end = start + maxLen;
  if (moved === "both") {
    // Dragging the whole window keeps its length.
    const len = Math.min(Math.max(end - start, minLen), maxLen);
    start = Math.min(Math.max(0, start), d - len);
    return { start: round(start), end: round(start + len) };
  }
  start = Math.min(Math.max(0, start), d);
  end = Math.min(Math.max(0, end), d);
  if (moved === "start") {
    start = Math.min(start, end - minLen);
    if (end - start > maxLen) end = start + maxLen;
    if (start < 0) { start = 0; end = Math.max(end, minLen); }
  } else {
    end = Math.max(end, start + minLen);
    if (end - start > maxLen) start = end - maxLen;
    if (end > d) { end = d; start = Math.min(start, d - minLen); }
  }
  return { start: round(Math.max(0, start)), end: round(Math.min(d, end)) };
}

/** The first `MAX_COVER_SECONDS` (or the whole video if shorter). */
export const initialCoverRange = (duration: number): CoverRange => clampCoverRange({ start: 0, end: MAX_COVER_SECONDS }, duration, "both");

/** Even-numbered output size for a video, longest side capped at COVER_VIDEO_SIDE. */
export function coverOutputSize(w: number, h: number): { width: number; height: number } {
  const scale = Math.min(1, COVER_VIDEO_SIDE / Math.max(w, h, 1));
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(w), height: even(h) };
}

export type CoverCrop = { left: number; top: number; width: number; height: number };

/** Turns the cropper's frame position into a whole-pixel, even-sized crop inside the video (display pixels). */
export function evenCrop(r: { sx: number; sy: number; sw: number; sh: number }, video: { w: number; h: number }): CoverCrop {
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  const width = Math.min(even(r.sw), even(video.w));
  const height = Math.min(even(r.sh), even(video.h));
  const left = Math.min(Math.max(0, Math.round(r.sx)), video.w - width);
  const top = Math.min(Math.max(0, Math.round(r.sy)), video.h - height);
  return { left, top, width, height };
}

/** True when the crop keeps (almost) the whole picture, so a device that can't crop can still use the video as it is. */
export const cropIsWholeFrame = (c: CoverCrop | undefined, video: { w: number; h: number }) =>
  !c || (c.width >= video.w * 0.98 && c.height >= video.h * 0.98);

export class CoverTrimError extends Error {}

/**
 * Cuts [start, end] out of `file`, drops the sound, shrinks it to a banner-sized H.264 MP4 and returns it.
 * Uses the phone's own encoder (WebCodecs). On a device that can't do that, a video that is already
 * short and small enough is used as it is; anything else gets a clear error.
 */
export async function trimCoverClip(file: File, range: CoverRange, onProgress?: (pct: number) => void, crop?: { rect: CoverCrop; whole: boolean }): Promise<File> {
  const len = range.end - range.start;
  if (!(len > 0) || len > MAX_COVER_SECONDS + 0.05) throw new CoverTrimError(`Pick up to ${MAX_COVER_SECONDS} seconds`);
  const asIs = () => {
    // Already a short, small MP4/WebM that starts where they chose: nothing to cut.
    if (range.start < 0.1 && (!crop || crop.whole) && file.size <= MAX_COVER_BYTES && /^video\/(mp4|webm)$/.test(file.type)) return file;
    throw new CoverTrimError("This device can't cut videos. Update the app or your browser, or pick a clip that's already 10 seconds or shorter and leave it uncropped.");
  };
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") return asIs();

  const { Input, Output, Conversion, ALL_FORMATS, BlobSource, BufferTarget, Mp4OutputFormat, QUALITY_MEDIUM } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new CoverTrimError("This file has no video in it");
  const { width } = crop ? coverOutputSize(crop.rect.width, crop.rect.height) : coverOutputSize(track.displayWidth, track.displayHeight);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const conversion = await Conversion.init({
    input, output,
    tracks: "primary",
    trim: { start: range.start, end: range.end },
    video: { width, codec: "avc", quality: QUALITY_MEDIUM, frameRate: COVER_FPS, ...(crop && !crop.whole ? { crop: crop.rect } : {}) },
    audio: { discard: true },
    showWarnings: false,
  });
  if (!conversion.isValid) return asIs();
  conversion.onProgress = (p: number) => onProgress?.(Math.round(p * 100));
  await conversion.execute();
  const buffer = (output.target as InstanceType<typeof BufferTarget>).buffer;
  if (!buffer || buffer.byteLength === 0) throw new CoverTrimError("Couldn't cut this video. Try another one.");
  if (buffer.byteLength > MAX_COVER_BYTES) throw new CoverTrimError("That clip came out too big. Try a shorter part.");
  return new File([buffer], "cover.mp4", { type: "video/mp4" });
}

/** Loads a video file into a hidden <video> and waits until it can be seeked. */
export function loadVideo(src: string, timeoutMs = 15_000): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.crossOrigin = "anonymous";
    const t = window.setTimeout(() => reject(new Error("timeout")), timeoutMs);
    v.onloadedmetadata = () => { window.clearTimeout(t); resolve(v); };
    v.onerror = () => { window.clearTimeout(t); reject(new Error("unreadable")); };
    v.src = src;
  });
}

/** Seeks a video and draws that frame into a JPEG (longest side `side`). Resolves null if the frame can't be read. */
export async function frameAt(v: HTMLVideoElement, time: number, side = COVER_VIDEO_SIDE, quality = 0.8): Promise<Blob | null> {
  try {
    await new Promise<void>((resolve, reject) => {
      const t = window.setTimeout(() => reject(new Error("seek timeout")), 8_000);
      v.onseeked = () => { window.clearTimeout(t); resolve(); };
      v.currentTime = Math.max(0, Math.min(time, (v.duration || time) - 0.05));
    });
    const w = v.videoWidth, h = v.videoHeight;
    if (!w || !h) return null;
    const scale = Math.min(1, side / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    return await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", quality));
  } catch { return null; }
}

/** A still from the start of the finished clip, shown while the cover video loads (and to data savers). */
export async function posterOf(clip: Blob): Promise<File | null> {
  const url = URL.createObjectURL(clip);
  try {
    const v = await loadVideo(url);
    const jpg = await frameAt(v, 0.1);
    v.removeAttribute("src"); v.load();
    return jpg ? new File([jpg], "cover-poster.jpg", { type: "image/jpeg" }) : null;
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

/** Whether this viewer asked for less motion or less data, in which case the cover shows its still only. */
export function prefersStillCover(): boolean {
  try {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return true;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    return !!conn?.saveData || conn?.effectiveType === "slow-2g" || conn?.effectiveType === "2g";
  } catch { return false; }
}

export const fmtSeconds = (s: number) => {
  const t = Math.max(0, s);
  const m = Math.floor(t / 60);
  const sec = t - m * 60;
  return `${m}:${sec < 10 ? "0" : ""}${sec.toFixed(1)}`;
};
