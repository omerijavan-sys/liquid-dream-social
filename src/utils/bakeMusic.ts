import { holdOffscreen, pickVideoMime, videoExt, watchFrames } from "@/utils/media";
/**
 * Locks a chosen song into the media itself, like Instagram: the picture (photo or video) is replayed onto a canvas
 * while the song clip is mixed into the sound track, and the result is recorded as one video file. Once posted,
 * the song is part of the post and can never drift, stall or play on its own.
 *
 * Posts whose song is baked in keep the song's name for the label, but their music_url is marked with BAKED so
 * players show the name only and let the video's own sound play.
 */
export type MusicMix = {
  /** Stream URL of the song. */
  url: string;
  /** Where the chosen clip starts in the song, in seconds. */
  start?: number;
  /** Length of the chosen clip, in seconds. */
  len?: number;
  /** 0..1 */
  musicVol?: number;
  /** 0..1, the video's own sound. */
  videoVol?: number;
  /** Play the audio once instead of looping it under a longer video (a voiceover, not a song). */
  once?: boolean;
};

export const BAKED = "baked:";
/** Marks a song URL as already inside the media file. */
export const markBaked = (url?: string | null) => `${BAKED}${url ?? ""}`;
export const isBaked = (url?: string | null) => !!url && url.startsWith(BAKED);
/** The song's own URL (for "use this audio"), with the baked mark removed. */
export const songUrl = (url?: string | null) => (isBaked(url) ? url!.slice(BAKED.length) || null : url ?? null);

const PHOTO_SECS = 15;

async function songObjectUrl(url: string): Promise<string> {
  const r = await fetch(url, { mode: "cors" });
  if (!r.ok) throw new Error(`song ${r.status}`);
  const blob = await r.blob();
  if (blob.size < 2000) throw new Error("song empty");
  return URL.createObjectURL(blob);
}

const loadMeta = <T extends HTMLMediaElement>(el: T) => new Promise<T>((res, rej) => {
  el.onloadedmetadata = () => res(el); el.onerror = () => rej(new Error("load"));
  window.setTimeout(() => rej(new Error("timeout")), 20000);
});

/**
 * Returns a video with the song mixed in, or null when it can't be done here (no recorder, song can't be fetched…),
 * in which case the caller keeps the song as a separate track.
 */
export async function bakeMusic(src: File, kind: "image" | "video", mix: MusicMix, onProgress?: (pct: number) => void, opts: { css?: string; maxSide?: number; bitrate?: number } = {}): Promise<File | null> {
  // Only a direct audio link can be mixed in; YouTube-only songs ("yt:…") play alongside the post instead.
  if (typeof MediaRecorder === "undefined" || typeof AudioContext === "undefined" || !mix.url || !/^(https?:|blob:)/i.test(mix.url)) return null;
  const css = opts.css && opts.css !== "none" ? opts.css : "none";
  const maxSide = opts.maxSide ?? 1280;
  const srcUrl = URL.createObjectURL(src);
  let songUrlObj = "";
  let ac: AudioContext | null = null;
  let timer = 0;
  const releases: (() => void)[] = [];
  try {
    songUrlObj = await songObjectUrl(mix.url);
    const audio = await loadMeta(Object.assign(document.createElement("audio"), { src: songUrlObj, preload: "auto" }));

    let picture: HTMLVideoElement | HTMLImageElement;
    let w: number, h: number, dur: number;
    if (kind === "video") {
      const v = document.createElement("video");
      Object.assign(v, { src: srcUrl, playsInline: true, preload: "auto" });
      releases.push(holdOffscreen(v));
      await loadMeta(v);
      if (!Number.isFinite(v.duration) || v.duration > 180 || !v.videoWidth) return null;
      picture = v; w = v.videoWidth || 720; h = v.videoHeight || 1280; dur = v.duration;
    } else {
      const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("photo")); i.src = srcUrl; });
      picture = img; w = img.naturalWidth || 1080; h = img.naturalHeight || 1350;
      dur = Math.max(5, Math.min(30, mix.len || PHOTO_SECS));
    }

    const scale = Math.min(1, maxSide / Math.max(w, h));
    const canvas = document.createElement("canvas");
    // even sizes keep hardware encoders happy
    canvas.width = Math.max(2, Math.round((w * scale) / 2) * 2); canvas.height = Math.max(2, Math.round((h * scale) / 2) * 2);
    const ctx = canvas.getContext("2d");
    if (!ctx || typeof canvas.captureStream !== "function") return null;

    ac = new AudioContext();
    const dest = ac.createMediaStreamDestination();
    const songGain = ac.createGain(); songGain.gain.value = mix.musicVol ?? 1;
    ac.createMediaElementSource(audio).connect(songGain).connect(dest); // not wired to the speakers: baking is silent
    if (picture instanceof HTMLVideoElement) {
      try {
        const vg = ac.createGain(); vg.gain.value = mix.videoVol ?? 1;
        ac.createMediaElementSource(picture).connect(vg).connect(dest);
      } catch { /* clip without sound */ }
    }
    const out = canvas.captureStream(30);
    dest.stream.getAudioTracks().forEach((t) => out.addTrack(t));

    const mime = pickVideoMime();
    const rec = new MediaRecorder(out, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: opts.bitrate ?? 4_000_000, audioBitsPerSecond: 128000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });

    const clipStart = Math.max(0, Math.min(mix.start ?? 0, Math.max(0, (audio.duration || 0) - 1)));
    const clipLen = Math.max(3, mix.len || 30);
    audio.currentTime = clipStart;
    await new Promise<void>((r) => { audio.onseeked = () => r(); window.setTimeout(r, 1500); });

    const paint = () => {
      ctx.filter = "none"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.filter = css;
      ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
      ctx.filter = "none";
    };
    paint();
    await ac.resume().catch(() => undefined);
    rec.start(500);
    await audio.play();
    const t0 = performance.now();
    const frames = picture instanceof HTMLVideoElement ? watchFrames(picture) : null;
    if (picture instanceof HTMLVideoElement) await picture.play();
    // A timer (not animation frames) keeps baking going even if the screen is switched off for a moment.
    timer = window.setInterval(() => {
      paint();
      // keep the song inside the chosen clip, looping it if the video runs longer
      if (!mix.once && (audio.currentTime >= clipStart + clipLen || audio.ended)) { audio.currentTime = clipStart; if (audio.paused) void audio.play(); }
      const el = picture instanceof HTMLVideoElement ? picture.currentTime : (performance.now() - t0) / 1000;
      onProgress?.(Math.min(99, Math.round((el / dur) * 100)));
    }, 1000 / 30);
    await new Promise<void>((res) => {
      const cap = window.setTimeout(res, (dur + 5) * 1000);
      if (picture instanceof HTMLVideoElement) picture.onended = () => { window.clearTimeout(cap); res(); };
      else window.setTimeout(() => { window.clearTimeout(cap); res(); }, dur * 1000);
    });
    window.clearInterval(timer); timer = 0;
    audio.pause();
    rec.stop(); await stopped;
    if (frames && picture instanceof HTMLVideoElement && !frames.healthy(picture.currentTime || dur)) return null; // picture didn't come through
    const type = (rec.mimeType || mime || "video/webm").split(";")[0];
    const blob = new Blob(chunks, { type });
    if (blob.size < 1000) return null;
    onProgress?.(100);
    return new File([blob], `music-${Date.now()}.${videoExt(type)}`, { type });
  } catch {
    return null;
  } finally {
    if (timer) window.clearInterval(timer);
    releases.forEach((r) => r());
    URL.revokeObjectURL(srcUrl);
    if (songUrlObj) URL.revokeObjectURL(songUrlObj);
    void ac?.close().catch(() => undefined);
  }
}
