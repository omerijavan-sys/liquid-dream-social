import { magicOn, quack } from "@/lib/magicMode";
import { Capacitor } from "@capacitor/core";

/**
 * Aurora's ears and voice. Her ears are her own: speech is recorded and transcribed by Primegram's speech service,
 * never Google's recognizer. Her voice uses the phone's text-to-speech (or the browser's). The voice is always a woman's.
 */
const native = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
const nativeTTS = () => native() && Capacitor.isPluginAvailable("TextToSpeech");
const FEMALE = /female|woman|natural|samantha|karen|moira|tessa|serena|ava\b|allison|susan|zira|hazel|aria|jenny|libby|sonia|google uk english female|google us english|-x-(tpf|iob|iog|sfg|iol|enb|ene|afs|tpc)/i;
/**
 * Higher = better. Natural-sounding voices that live ON the device win: cloud voices ("network", "Online") sound good
 * but every sentence is downloaded first, which is what made Aurora's voice lag behind her text.
 */
const score = (name: string, local?: boolean): number => {
  let n = 0;
  if (/natural|neural|wavenet|studio|premium|enhanced/i.test(name)) n += 4;
  if (/aria|jenny|ava\b|samantha|allison|serena|sonia|libby|-x-(tpf|iob|sfg|tpc|iog)/i.test(name)) n += 4;
  if (/-local$/i.test(name)) n += 5;            // Android: the same Google voice, stored on the phone
  if (/network/i.test(name)) n -= 6;            // Android: streamed from Google, adds a delay per sentence
  if (local === true) n += 6;                   // browser voice that runs offline
  if (local === false || /online/i.test(name)) n -= 4;
  if (/espeak|compact|robot/i.test(name)) n -= 8;
  return n;
};
const MALE = /\bmale\b|daniel|david|mark|george|alex\b|fred|-x-(tpd|iom|rjs|gba)/i;

const canRecord = () => typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
export const canListen = () => canRecord();

/* ---------------- voice ---------------- */
let webVoice: SpeechSynthesisVoice | null | undefined;
const loadVoices = () => new Promise<SpeechSynthesisVoice[]>((res) => {
  const s = window.speechSynthesis; if (!s) return res([]);
  const v = s.getVoices(); if (v.length) return res(v);
  const t = setTimeout(() => res(s.getVoices()), 1500);
  s.addEventListener("voiceschanged", () => { clearTimeout(t); res(s.getVoices()); }, { once: true });
});
const pickWebVoice = async () => {
  if (webVoice !== undefined) return webVoice;
  const vs = (await loadVoices()).filter((v) => /^en/i.test(v.lang));
  const pool = vs.filter((v) => !MALE.test(v.name));
  webVoice = [...(pool.length ? pool : vs)].sort((a, b) => score(b.name, b.localService) - score(a.name, a.localService) || Number(FEMALE.test(b.name)) - Number(FEMALE.test(a.name)))[0] ?? null;
  return webVoice;
};

let stopFlag = 0;
const inflight = new Set<AbortController>(); // voice downloads still running, cancelled when she is interrupted
let interrupted = 0;
export const stopSpeaking = () => {
  stopFlag++;
  interrupted++; inflight.forEach((c) => c.abort()); inflight.clear(); voiceCache.clear();
  try { current?.pause(); current = null; } catch { /* ignore */ }
  try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  if (nativeTTS()) void import("@capacitor-community/text-to-speech").then((m) => m.TextToSpeech.stop()).catch(() => undefined);
};

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty"];
const say99 = (n: number) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : ""));
/** "10:30 AM" -> "ten thirty A M", "7:05 pm" -> "seven oh five P M", "9:00" -> "nine o'clock" */
const spokenTime = (h: string, m: string, ap?: string) => {
  const hh = Number(h) % 24, mm = Number(m);
  const hour = ap ? say99(((hh + 11) % 12) + 1) : say99(hh);
  const min = mm === 0 ? (ap ? "" : " o'clock") : mm < 10 ? ` oh ${say99(mm)}` : ` ${say99(mm)}`;
  const suffix = ap ? ` ${ap.replace(/\./g, "").toUpperCase().split("").join(" ")}` : "";
  return `${hour}${min}${suffix}`;
};
const natural = (t: string) => t
  .replace(/\b(\d{1,2}):(\d{2})\s?([ap]\.?m\.?)?(?!\d)/gi, (_m, h, mi, ap) => spokenTime(h, mi, ap))
  .replace(/\b(?:KES|KSh|Ksh|Kshs)\.?\s?([\d,]+(?:\.\d+)?)/g, (_m, n) => `${n.replace(/,/g, "")} shillings`)
  .replace(/(\d+)\s?°\s?C\b/g, "$1 degrees").replace(/(\d+)\s?°\s?F\b/g, "$1 degrees fahrenheit").replace(/(\d+)\s?°/g, "$1 degrees")
  .replace(/(\d+)\s?%/g, "$1 percent").replace(/&/g, " and ")
  .replace(/\bvs\.?\b/gi, "versus").replace(/\be\.g\./gi, "for example").replace(/\bi\.e\./gi, "that is")
  .replace(/^\s*[-•*]\s+/gm, "").replace(/\*\*|__|~~/g, "")
  .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ").replace(/\s*[\u2014\u2013]\s*/g, ", ");
export const spokenText = (t: string) => clean(t);
const clean = (t: string) => natural(t).replace(/```[\s\S]*?```/g, " ").replace(/\[\[ACTION:[\s\S]*?\]\]/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/[#*_`~>\[\]()]/g, "").replace(/\s+/g, " ").trim();
const chunks = (t: string) => t.match(/[^.!?\n]+[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [t];

/** After the mic was used, make sure the phone is back in normal playback mode so Aurora is audible. */
const audioReset = async () => { if (!native()) return; try { const { AuroraDevice } = await import("@/services/AuroraDevice"); await AuroraDevice.audioReset(); } catch { /* older app */ } };

let nativeVoice: Promise<number | undefined> | null = null;
/** Looks up the phone's female voice once (this call is slow on Android, so never repeat it per reply). */
const getNativeVoice = () => (nativeVoice ??= (async () => {
  try {
    const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
    const { voices } = await TextToSpeech.getSupportedVoices();
    const en = voices.map((v, i) => ({ v, i })).filter((x) => /^en/i.test(x.v.lang));
    const pool = en.filter((x) => !MALE.test(x.v.name));
    return [...(pool.length ? pool : en)].sort((a, b) => score(b.v.name) - score(a.v.name) || Number(FEMALE.test(b.v.name)) - Number(FEMALE.test(a.v.name)))[0]?.i;
  } catch { return undefined; }
})());
/** Call when Aurora opens so her voice is ready before the first reply. */
let engineWarm = false;
export const warmSpeech = () => {
  prepareFillers();
  if (cloudVoiceOn()) { void fetch(`${TTS_URL}?ping=1`, { cache: "no-store" }).catch(() => undefined); } // wake the voice server now, not when she first answers
  if (!nativeTTS()) { void pickWebVoice(); return; }
  void getNativeVoice().then(async (voice) => {
    if (engineWarm) return; engineWarm = true;
    // a silent, tiny utterance starts the phone's TTS engine now, not when Aurora first answers
    try { const { TextToSpeech } = await import("@capacitor-community/text-to-speech"); await TextToSpeech.speak({ text: ".", volume: 0, rate: 2, lang: "en-US", category: "ambient", ...(voice !== undefined ? { voice } : {}) }); } catch { /* ignore */ }
  });
};

/* ---------------- natural voice: a real-sounding neural voice (Ava) from Primegram's server ---------------- */
const TTS_URL = typeof location !== "undefined" && /(^|\.)primegramx\.co\.ke$/.test(location.hostname) ? "/api/tts" : "https://primegramx.co.ke/api/tts";
let cloudOffUntil = 0;
const voiceCache = new Map<string, Promise<string | null>>(); // sentence -> playable audio URL
let current: HTMLAudioElement | null = null;
/** The natural voice is on unless the user picked the phone's voice, or the server failed recently. */
const cloudVoiceOn = () => {
  if (Date.now() < cloudOffUntil || typeof Audio === "undefined") return false;
  try { return localStorage.getItem("aurora_voice_style") !== "device"; } catch { return true; }
};
const offForAWhile = () => { cloudOffUntil = Date.now() + 3 * 60_000; };
/** The natural voice the user picked in Settings (Ava by default). */
export const AURORA_VOICES = [
  { id: "ava", name: "Ava", note: "American · calm and natural, closest to Siri" },
  { id: "brian", name: "Brian", note: "American · calm male, steady" },
  { id: "emma", name: "Emma", note: "American · bright and friendly" },
  { id: "jenny", name: "Jenny", note: "American · calm assistant voice" },
  { id: "michelle", name: "Michelle", note: "American · smooth and soft" },
  { id: "aria", name: "Aria", note: "American · confident" },
  { id: "sonia", name: "Sonia", note: "British · polished" },
  { id: "libby", name: "Libby", note: "British · gentle" },
  { id: "natasha", name: "Natasha", note: "Australian · relaxed" },
  { id: "andrew", name: "Andrew", note: "American · warm male" },
] as const;
const voiceName = () => { try { return localStorage.getItem("aurora_voice_name") || "ava"; } catch { return "ava"; } };
const voiceSpeed = () => { try { return Number(localStorage.getItem("aurora_voice_speed") ?? 3) || 0; } catch { return 3; } }; // +3% = a slightly conversational 1.03x
export const setAuroraVoice = (id: string, speed?: number) => {
  try { localStorage.setItem("aurora_voice_name", id); if (speed !== undefined) localStorage.setItem("aurora_voice_speed", String(speed)); localStorage.setItem("aurora_voice_style", "natural"); } catch { /* ignore */ }
  cloudOffUntil = 0; voiceCache.clear();
};
/** Short first part so she starts talking fast; later parts can be longer. */
const cloudParts = (say: string) => {
  const out: string[] = []; let cur = "";
  for (const c of chunks(say)) {
    const limit = out.length === 0 ? 50 : 320;
    if (cur && (cur + " " + c).length > limit) { out.push(cur); cur = c; } else cur = cur ? `${cur} ${c}` : c;
  }
  if (cur) out.push(cur);
  return out.flatMap((p) => p.length > 390 ? p.match(/.{1,380}(\s|$)/g)?.map((x) => x.trim()).filter(Boolean) ?? [p] : [p]);
};
async function fetchVoice(text: string): Promise<string | null> {
  const gen = interrupted;
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const tok = (await supabase.auth.getSession()).data.session?.access_token;
    if (!tok) return null;
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 7000); inflight.add(ctrl);
    const r = await fetch(TTS_URL, { method: "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" }, body: JSON.stringify({ text, voice: voiceName(), speed: voiceSpeed() }), signal: ctrl.signal });
    clearTimeout(t); inflight.delete(ctrl);
    if (!r.ok) { if (r.status !== 401) offForAWhile(); return null; }
    const b = await r.blob();
    return b.size > 500 ? URL.createObjectURL(b) : null;
  } catch { if (gen === interrupted) offForAWhile(); return null; }
}
const want = (p: string) => { if (!voiceCache.has(p)) voiceCache.set(p, fetchVoice(p)); if (voiceCache.size > 30) voiceCache.delete(voiceCache.keys().next().value as string); };
/** Start downloading the voice for `text` now (call as soon as a sentence is known, before it's spoken). */
export const prepareSpeech = (text: string) => { const say = clean(text); if (say && cloudVoiceOn()) cloudParts(say).forEach(want); };

/* ---------------- voice level (drives the orb) and instant filler phrases ---------------- */
let levelCb: ((v: number) => void) | null = null;
/** The orb listens here: called ~60 times a second while Aurora speaks, with her loudness 0..1. */
export const onSpeechLevel = (fn: ((v: number) => void) | null) => { levelCb = fn; };
let speechCtx: AudioContext | null = null;
const meterAudio = (a: HTMLAudioElement): (() => void) => {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    speechCtx = speechCtx ?? new AC(); void speechCtx.resume().catch(() => undefined);
    const an = speechCtx.createAnalyser(); an.fftSize = 512; an.smoothingTimeConstant = 0.5;
    const src = speechCtx.createMediaElementSource(a); src.connect(an); an.connect(speechCtx.destination);
    const buf = new Uint8Array(an.frequencyBinCount); let raf = 0, sm = 0;
    const tick = () => {
      an.getByteFrequencyData(buf);
      // voice sits in the low-mid bands: weight them, so consonants and vowels both move the orb
      let sum = 0, n = Math.min(48, buf.length); for (let i = 2; i < n; i++) sum += buf[i];
      const v = Math.min(1, (sum / (n - 2)) / 140);
      sm = sm * 0.55 + v * 0.45; levelCb?.(sm); raf = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(raf); levelCb?.(0); try { src.disconnect(); an.disconnect(); } catch { /* ignore */ } };
  } catch { return () => undefined; }
};
/** For the phone's own voice, which can't be tapped: a soft breathing pulse while she talks. */
const pulseLevel = (): (() => void) => {
  const t0 = Date.now(); const id = window.setInterval(() => levelCb?.(0.25 + 0.2 * Math.abs(Math.sin((Date.now() - t0) / 140)) + 0.1 * Math.random()), 50);
  return () => { clearInterval(id); levelCb?.(0); };
};

const FILLERS = ["One sec.", "Let me check that.", "Looking into it.", "Hang on.", "Give me a moment."];
const fillerUrls = new Map<string, string>();
let fillerBusy: Promise<void> = Promise.resolve();
/** Download the short "one sec" phrases once, so they play instantly from memory later. */
export const prepareFillers = () => { if (!cloudVoiceOn()) return; FILLERS.forEach((f) => { if (!fillerUrls.has(f)) void fetchVoice(f).then((u) => { if (u) fillerUrls.set(f, u); }); }); };
/** A brief spoken acknowledgment while the real answer is still being worked out. */
export const speakFiller = (): void => {
  const urls = [...fillerUrls.values()]; if (!urls.length) return;
  const url = urls[Math.floor(Math.random() * urls.length)];
  fillerBusy = new Promise<void>((done) => {
    const a = new Audio(url); const stop = meterAudio(a);
    a.onended = a.onerror = () => { stop(); done(); };
    a.play().catch(() => { stop(); done(); });
    setTimeout(() => { stop(); done(); }, 3000);
  });
};

/** Plays the natural voice. Returns how many parts were spoken; the caller finishes the rest with the phone's voice. */
async function playNatural(parts: string[], mine: number, onStart?: () => void): Promise<number> {
  parts.forEach(want);
  let started = false;
  for (let i = 0; i < parts.length; i++) {
    const pending = voiceCache.get(parts[i]) ?? Promise.resolve(null);
    // the first sentence must not keep her silent: if the natural voice isn't ready in ~2s, the phone voice starts instead
    const url = i === 0 && !started ? await Promise.race([pending, new Promise<null>((r) => setTimeout(() => r(null), 1200))]) : await pending;
    voiceCache.delete(parts[i]);
    if (mine !== stopFlag) { if (url) URL.revokeObjectURL(url); return parts.length; }
    if (!url) return i;
    const ok = await new Promise<boolean>((done) => {
      const a = new Audio(url); current = a;
      const unmeter = meterAudio(a);
      a.onplaying = () => { if (!started) { started = true; onStart?.(); } };
      a.onended = () => { unmeter(); done(true); }; a.onerror = () => { unmeter(); done(false); };
      a.play().catch(() => { unmeter(); done(false); });
    });
    URL.revokeObjectURL(url); current = null;
    if (!ok) { if (!started) offForAWhile(); return i; }
  }
  return parts.length;
}

/** Speaks `text` in a woman's voice. Resolves when finished (or immediately if no voice is available). */
export async function speakAurora(text: string, onStart?: () => void): Promise<void> {
  let say = clean(text); if (!say) return;
  if (magicOn()) quack(); // magic mode: a duck quack before she speaks
  const mine = ++stopFlag;
  await Promise.race([fillerBusy, new Promise((r) => setTimeout(r, 1500))]);
  await audioReset();
  if (cloudVoiceOn()) {
    const parts = cloudParts(say);
    const done = await playNatural(parts, mine, onStart);
    if (done >= parts.length || mine !== stopFlag) return;
    say = parts.slice(done).join(" "); // finish with the phone's own voice
  }
  if (nativeTTS()) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      const voice = await getNativeVoice();
      onStart?.(); const unpulse = pulseLevel();
      try {
      for (const c of chunks(say)) { if (mine !== stopFlag) return; await TextToSpeech.speak({ text: c, lang: "en-US", rate: 1.02, pitch: 1.04, volume: 1, category: "ambient", ...(voice !== undefined ? { voice } : {}) }); }
      } finally { unpulse(); }
      return;
    } catch { /* fall through to the web voice */ }
  }
  const s = window.speechSynthesis; if (!s) return;
  const v = await pickWebVoice();
  s.cancel();
  const unpulseWeb = pulseLevel();
  try {
  for (const c of chunks(say)) {
    if (mine !== stopFlag) return;
    await new Promise<void>((done) => {
      const u = new SpeechSynthesisUtterance(c);
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-US";
      u.rate = 1.02; u.pitch = 1.04; u.volume = 1;
      let started = false;
      u.onstart = () => { if (!started) { started = true; onStart?.(); } };
      u.onend = () => done(); u.onerror = () => done();
      s.speak(u);
      // some engines never fire events: don't hang the conversation
      setTimeout(() => { if (!started) { started = true; onStart?.(); } }, 800);
      setTimeout(done, 20000);
    });
  }
  } finally { unpulseWeb(); }
}

/* ---------------- ears ---------------- */
export interface Listener { stop: () => void }
export interface ListenOpts {
  onPartial?: (t: string) => void;
  onFinal: (t: string) => void;
  onEnd?: () => void;
  onError?: (code: string) => void;
  continuous?: boolean;
  /** Don't fall back to cloud transcription (used by the always-on wake listener, which would upload constantly). */
  noCloud?: boolean;
  /** Microphone loudness 0-1 while listening (Android app). */
  onLevel?: (v: number) => void;
  /** The microphone is open and waiting for speech. */
  onReady?: () => void;
}

/** Which listener the last request used (shown with errors, to diagnose phones). */
export let earsUsed = "none";

/** The exact reason of the last listening failure (for the status line and logs). */
export let lastErrorDetail = "";

/**
 * Starts one recognition run with Aurora's own ears: the request is recorded on the device and transcribed by
 * Primegram's speech service (aurora-stt). Google's speech recognition (the phone's recognizer, Google's voice-input
 * screen and the browser's Web Speech API) is no longer used. The "Hey Aurora" wake word runs separately, on the
 * phone's offline keyword spotter (see AuroraWake), so `noCloud` listeners get nothing here.
 */
export async function listen(o: ListenOpts): Promise<Listener> {
  if (o.noCloud || !canRecord()) {
    lastErrorDetail = o.noCloud ? "unsupported · wake word runs on the keyword spotter" : "unsupported · no recorder";
    o.onError?.("unsupported"); o.onEnd?.(); return { stop() {} };
  }
  earsUsed = "aurora";
  return cloudListen({
    ...o,
    onError: (code) => { lastErrorDetail = `${code} · aurora`; console.warn("[aurora] mic error:", lastErrorDetail); o.onError?.(code); },
  });
}

/* ---------------- Aurora's ears: record one request, transcribe on Primegram's server (works in every browser and the app) ---------------- */
const GHOST = /^(thank you\.?|thanks for watching!?|you\.?|bye\.?)$/i;

async function cloudListen(o: ListenOpts): Promise<Listener> {
  let done = false, cancelled = false, spoke = false;
  let stream: MediaStream | null = null, ctx: AudioContext | null = null, rec: MediaRecorder | null = null, tick = 0;
  const finish = () => {
    if (done) return; done = true;
    clearInterval(tick);
    stream?.getTracks().forEach((t) => t.stop());
    void ctx?.close().catch(() => undefined);
    o.onEnd?.();
  };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    o.onError?.((e as Error)?.name === "NotAllowedError" ? "not-allowed" : "audio-capture"); finish(); return { stop() {} };
  }
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  ctx = new AC(); void ctx.resume().catch(() => undefined);
  const an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize);
  const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
  rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    if (cancelled || !spoke) { finish(); return; }
    try {
      const blob = new Blob(chunks, { type: rec?.mimeType || "audio/webm" });
      const { authHeader } = await import("@/utils/authFetch");
      const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/aurora-stt`, { method: "POST", headers: { "Content-Type": blob.type, Authorization: await authHeader() }, body: blob });
      const j = await r.json().catch(() => ({}));
      stream?.getTracks().forEach((t) => t.stop()); await audioReset(); // free the mic and normal volume before she answers
      if (!r.ok) o.onError?.(j.error ? `stt: ${j.error}` : "stt-failed");
      else { const text = String(j.text ?? "").trim(); if (text && !GHOST.test(text)) { o.onPartial?.(text); o.onFinal(text); } }
    } catch { o.onError?.("stt-failed"); }
    finish();
  };
  rec.start(250);
  o.onReady?.();
  // simple voice-activity detection: learn the room's noise, then stop ~1s after you finish speaking
  const t0 = Date.now(); let floor = 0, samples = 0, lastVoice = 0;
  tick = window.setInterval(() => {
    an.getFloatTimeDomainData(buf);
    let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length), now = Date.now();
    o.onLevel?.(Math.min(1, rms * 8));
    if (samples < 4) { floor = (floor * samples + rms) / (samples + 1); samples++; return; }
    const loud = rms > Math.max(0.018, floor * 3);
    if (loud) { if (!spoke) o.onPartial?.("…"); spoke = true; lastVoice = now; }
    else if (!spoke) floor = floor * 0.95 + rms * 0.05;
    const stopNow = (spoke && now - lastVoice > 850) || (!spoke && now - t0 > 8000) || now - t0 > 15000;
    if (stopNow && rec?.state === "recording") { clearInterval(tick); rec.stop(); }
  }, 100);
  return { stop: () => { cancelled = true; clearInterval(tick); if (rec?.state === "recording") rec.stop(); else finish(); } };
}

const lev = (a: string, b: string) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
// how recognisers commonly hear "Aurora"
const SOUNDS = new Set(["aurora", "auroras", "arora", "orora", "aurore", "aurara", "urora", "rora", "lora", "laura", "lauren", "dora", "ora", "oro", "aura", "aurelia", "eurora", "ororo", "arura", "aurola", "oriole"]);
const aurora = (w: string) => SOUNDS.has(w) || (w.length >= 4 && lev(w, "aurora") <= 2);
const HEY = new Set(["hey", "hi", "hello", "ok", "okay", "yo", "hay", "a", "eh", "ay", "hey,", "oh"]);

/** Finds "Hey Aurora" (or just "Aurora" first) in what was heard, forgiving about accents and mishearings. Returns the rest of the sentence, or null. */
export function findWake(heard: string): string | null {
  const words = heard.toLowerCase().replace(/[^a-z' ]+/g, " ").split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/'s$/, "");
    if (!aurora(w)) continue;
    const afterHey = i > 0 && HEY.has(words[i - 1]);
    if (afterHey || i === 0 || i <= 2) return words.slice(i + 1).join(" ");
  }
  return null;
}
export const WAKE = /\b(?:hey|hi|hello|ok|okay|yo)[ ,]*(?:aurora|aurora's|a rora|arora|laura)\b/i;

/** A short two-note chime so you can hear that Aurora caught you. */
export function chime() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const c = new AC(); const t = c.currentTime;
    [[659, 0], [988, 0.14]].forEach(([f, d]) => { const o = c.createOscillator(), g = c.createGain(); o.type = "sine"; o.frequency.value = f; o.connect(g); g.connect(c.destination); g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.35, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.28); o.start(t + d); o.stop(t + d + 0.3); });
    setTimeout(() => void c.close().catch(() => undefined), 700);
  } catch { /* silent */ }
}
