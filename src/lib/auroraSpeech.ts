import { Capacitor } from "@capacitor/core";

/**
 * Aurora's ears and voice. In the Android app it uses the phone's native speech recognition and text-to-speech
 * (the WebView has neither); in a browser it uses the Web Speech API. The voice is always a woman's.
 */
const native = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
const nativeSR = () => native() && Capacitor.isPluginAvailable("SpeechRecognition");
const nativeTTS = () => native() && Capacitor.isPluginAvailable("TextToSpeech");
const webSR = () => !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
const FEMALE = /female|woman|samantha|karen|moira|tessa|serena|ava\b|allison|susan|zira|hazel|aria|jenny|libby|sonia|google uk english female|google us english|-x-(tpf|iob|iog|sfg|iol|enb|ene|afs|tpc)/i;
const MALE = /\bmale\b|daniel|david|mark|george|alex\b|fred|-x-(tpd|iom|rjs|gba)/i;

export const canListen = () => nativeSR() || webSR() || native();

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
  webVoice = vs.find((v) => FEMALE.test(v.name) && !MALE.test(v.name)) ?? vs.find((v) => !MALE.test(v.name)) ?? vs[0] ?? null;
  return webVoice;
};

let stopFlag = 0;
export const stopSpeaking = () => {
  stopFlag++;
  try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  if (nativeTTS()) void import("@capacitor-community/text-to-speech").then((m) => m.TextToSpeech.stop()).catch(() => undefined);
};

const clean = (t: string) => t.replace(/```[\s\S]*?```/g, " ").replace(/\[\[ACTION:[\s\S]*?\]\]/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/[#*_`~>\[\]()]/g, "").replace(/\s+/g, " ").trim();
const chunks = (t: string) => t.match(/[^.!?\n]+[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [t];

let nativeVoice: Promise<number | undefined> | null = null;
/** Looks up the phone's female voice once (this call is slow on Android, so never repeat it per reply). */
const getNativeVoice = () => (nativeVoice ??= (async () => {
  try {
    const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
    const { voices } = await TextToSpeech.getSupportedVoices();
    const en = voices.map((v, i) => ({ v, i })).filter((x) => /^en/i.test(x.v.lang));
    return (en.find((x) => FEMALE.test(x.v.name) && !MALE.test(x.v.name)) ?? en.find((x) => !MALE.test(x.v.name)))?.i;
  } catch { return undefined; }
})());
/** Call when Aurora opens so her voice is ready before the first reply. */
export const warmSpeech = () => { if (nativeTTS()) void getNativeVoice(); else void pickWebVoice(); };

/** Speaks `text` in a woman's voice. Resolves when finished (or immediately if no voice is available). */
export async function speakAurora(text: string, onStart?: () => void): Promise<void> {
  const say = clean(text); if (!say) return;
  const mine = ++stopFlag;
  if (nativeTTS()) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      const voice = await getNativeVoice();
      onStart?.();
      for (const c of chunks(say)) { if (mine !== stopFlag) return; await TextToSpeech.speak({ text: c, lang: "en-US", rate: 1, pitch: 1.12, volume: 1, category: "ambient", ...(voice !== undefined ? { voice } : {}) }); }
      return;
    } catch { /* fall through to the web voice */ }
  }
  const s = window.speechSynthesis; if (!s) return;
  const v = await pickWebVoice();
  s.cancel();
  for (const c of chunks(say)) {
    if (mine !== stopFlag) return;
    await new Promise<void>((done) => {
      const u = new SpeechSynthesisUtterance(c);
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-US";
      u.rate = 1; u.pitch = 1.12; u.volume = 1;
      let started = false;
      u.onstart = () => { if (!started) { started = true; onStart?.(); } };
      u.onend = () => done(); u.onerror = () => done();
      s.speak(u);
      // some engines never fire events: don't hang the conversation
      setTimeout(() => { if (!started) { started = true; onStart?.(); } }, 800);
      setTimeout(done, 20000);
    });
  }
}

/* ---------------- ears ---------------- */
export interface Listener { stop: () => void }
export interface ListenOpts {
  onPartial?: (t: string) => void;
  onFinal: (t: string) => void;
  onEnd?: () => void;
  onError?: (code: string) => void;
  continuous?: boolean;
}

/** Starts one recognition run. Always call the returned stop() when done. */
export async function listen(o: ListenOpts): Promise<Listener> {
  if (native() && !nativeSR() && !webSR()) { o.onError?.("update-app"); o.onEnd?.(); return { stop() {} }; }
  if (nativeSR()) {
    const { SpeechRecognition } = await import("@capacitor-community/speech-recognition");
    try {
      const av = await SpeechRecognition.available();
      if (!av.available) { o.onError?.("no-service"); o.onEnd?.(); return { stop() {} }; }
    } catch (e) { o.onError?.(`plugin: ${(e as Error)?.message ?? e}`); o.onEnd?.(); return { stop() {} }; }
    try {
      let perm = await SpeechRecognition.checkPermissions();
      if (perm.speechRecognition !== "granted") perm = await SpeechRecognition.requestPermissions();
      if (perm.speechRecognition !== "granted") { o.onError?.("not-allowed"); o.onEnd?.(); return { stop() {} }; }
    } catch (e) { o.onError?.(`permission: ${(e as Error)?.message ?? e}`); o.onEnd?.(); return { stop() {} }; }
    let last = ""; let ended = false;
    const finish = async () => {
      if (ended) return; ended = true;
      await SpeechRecognition.removeAllListeners().catch(() => undefined);
      if (last.trim()) o.onFinal(last.trim());
      o.onEnd?.();
    };
    await SpeechRecognition.addListener("partialResults", (d: { matches?: string[] }) => { last = d.matches?.[0] ?? last; o.onPartial?.(last); });
    await SpeechRecognition.addListener("listeningState", (d: { status: string }) => { if (d.status === "stopped") void finish(); });
    let started = false;
    await SpeechRecognition.addListener("listeningState", (d: { status: string }) => { if (d.status === "started") started = true; });
    try { await SpeechRecognition.start({ language: "en-US", maxResults: 1, partialResults: true, popup: false }); }
    catch (e) { o.onError?.(`start-failed: ${(e as Error)?.message ?? e}`); void finish(); }
    setTimeout(() => { if (!started && !ended) o.onError?.("no-start"); }, 4000);
    return { stop: () => { void SpeechRecognition.stop().catch(() => undefined); void finish(); } };
  }
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) { o.onError?.("unsupported"); o.onEnd?.(); return { stop() {} }; }
  const rec = new SR();
  rec.continuous = !!o.continuous; rec.interimResults = true; rec.lang = "en-US";
  rec.onresult = (e: any) => {
    let interim = "", fin = "";
    for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) fin += r[0].transcript; else interim += r[0].transcript; }
    if (interim || fin) o.onPartial?.((fin || interim).trim());
    if (fin.trim()) o.onFinal(fin.trim());
  };
  rec.onerror = (e: any) => o.onError?.(e?.error ?? "error");
  rec.onend = () => o.onEnd?.();
  try { rec.start(); } catch { o.onError?.("start-failed"); }
  return { stop: () => { try { rec.abort(); } catch { /* ignore */ } } };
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
