import { authHeader } from "@/utils/authFetch";

export type Caption = { start: number; end: number; text: string };

export const MAX_CAPTIONS = 600;
export const MAX_CAPTION_CHARS = 140;
const STT_RATE = 16000;
/** Raw files above this are not decoded on the phone (decoding needs the whole file in memory). */
export const MAX_CAPTION_SOURCE_BYTES = 120 * 1024 * 1024;

const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Clean whatever the speech service (or the database) gives back into safe, ordered caption lines. */
export const normalizeCaptions = (raw: unknown): Caption[] => {
  if (!Array.isArray(raw)) return [];
  const out: Caption[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const { start, end, text } = r as { start?: unknown; end?: unknown; text?: unknown };
    if (!isNum(start) || !isNum(end) || typeof text !== "string") continue;
    const clean = text.replace(/\s+/g, " ").trim().slice(0, MAX_CAPTION_CHARS);
    if (!clean) continue;
    const s = Math.max(0, Math.round(start * 100) / 100);
    const e = Math.max(s + 0.3, Math.round(end * 100) / 100);
    out.push({ start: s, end: e, text: clean });
  }
  out.sort((a, b) => a.start - b.start);
  // lines must not overlap: a line ends when the next begins
  for (let i = 0; i < out.length - 1; i++) if (out[i].end > out[i + 1].start) out[i].end = Math.max(out[i].start + 0.1, out[i + 1].start);
  return out.slice(0, MAX_CAPTIONS);
};

/** The line to show at time t (seconds), or null between lines. */
export const activeCaption = (captions: Caption[] | null | undefined, t: number): Caption | null => {
  if (!captions?.length) return null;
  let lo = 0, hi = captions.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = captions[mid];
    if (t < c.start) hi = mid - 1;
    else if (t >= c.end) lo = mid + 1;
    else return c;
  }
  return null;
};

/** Average the channels into one and resample (linear) to `toRate`. */
export const toMono16k = (channels: Float32Array[], fromRate: number, toRate = STT_RATE): Float32Array => {
  if (!channels.length) return new Float32Array(0);
  const len = channels[0].length;
  const mono = new Float32Array(len);
  for (const ch of channels) for (let i = 0; i < len; i++) mono[i] += ch[i] / channels.length;
  if (fromRate === toRate) return mono;
  const outLen = Math.floor(len * toRate / fromRate);
  const out = new Float32Array(outLen);
  const ratio = fromRate / toRate;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(i0 + 1, len - 1);
    const f = pos - i0;
    out[i] = mono[i0] * (1 - f) + mono[i1] * f;
  }
  return out;
};

/** 16-bit PCM WAV (mono). Small enough to send: about 32 KB per second of speech. */
export const encodeWav = (samples: Float32Array, rate = STT_RATE): Blob => {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
};

/** Pull the sound out of a video file as a small mono WAV. Returns null when the file has no usable audio track. */
export const extractSpeechWav = async (file: File): Promise<Blob | null> => {
  if (file.size > MAX_CAPTION_SOURCE_BYTES) return null;
  const Ctor = typeof OfflineAudioContext !== "undefined" ? OfflineAudioContext : (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Ctor) return null;
  try {
    const decoded = await new Ctor(1, 1, STT_RATE).decodeAudioData(await file.arrayBuffer());
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
    const mono = toMono16k(channels, decoded.sampleRate);
    if (mono.length < STT_RATE * 0.5) return null;
    return encodeWav(mono);
  } catch {
    return null; // no audio track, or the phone can't decode this format
  }
};

export type CaptionResult = { captions: Caption[]; reason?: "no_audio" | "no_speech" | "failed" | "too_big" };

/** Speech in the video becomes timed caption lines (Primegram's speech service, Whisper). */
export const generateCaptions = async (file: File): Promise<CaptionResult> => {
  if (file.size > MAX_CAPTION_SOURCE_BYTES) return { captions: [], reason: "too_big" };
  const wav = await extractSpeechWav(file);
  if (!wav) return { captions: [], reason: "no_audio" };
  try {
    const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/aurora-stt`, {
      method: "POST", headers: { "Content-Type": "audio/wav", "x-want-segments": "1", Authorization: await authHeader() }, body: wav,
    });
    if (!r.ok) return { captions: [], reason: "failed" };
    const j = await r.json().catch(() => ({}));
    const captions = normalizeCaptions(j.segments);
    return captions.length ? { captions } : { captions: [], reason: "no_speech" };
  } catch {
    return { captions: [], reason: "failed" };
  }
};
