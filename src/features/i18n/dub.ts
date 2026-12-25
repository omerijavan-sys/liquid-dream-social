import { Capacitor } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import { activeCaption, type Caption } from "@/features/reels/captions";

/**
 * Voice translation for reels and videos: the video's speech, as timed lines in the viewer's language (made once per
 * video and language by the `translate` function), read aloud with the phone's own voice while the original sound is
 * turned down. Where the phone has no voice for the language, the lines still show as subtitles.
 */
export type DubKind = "reel" | "post";
const memo = new Map<string, Promise<Caption[]>>();

export function fetchDub(kind: DubKind, id: string, lang: string): Promise<Caption[]> {
  const key = `${kind}:${id}:${lang}`;
  let p = memo.get(key);
  if (!p) {
    p = (async () => {
      const { data, error } = await supabase.functions.invoke("translate", { body: { kind, id, lang } });
      if (error) {
        let msg = "Couldn't translate this video";
        try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* keep default */ }
        throw new Error(msg);
      }
      return Array.isArray(data?.captions) ? (data.captions as Caption[]) : [];
    })();
    memo.set(key, p);
    p.catch(() => memo.delete(key)); // a failure can be retried
  }
  return p;
}

/* ---------------- the phone's voice ---------------- */
const nativeTts = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("TextToSpeech");
const base = (lang: string) => lang.split("-")[0].toLowerCase();
/** BCP-47 tag the voice engines understand ("zh-Hant" → "zh-TW", "fil" → "fil-PH"). */
export const speechTag = (lang: string) => (lang === "zh-Hant" ? "zh-TW" : lang === "yue" ? "zh-HK" : lang);

const webVoices = () => new Promise<SpeechSynthesisVoice[]>((res) => {
  const s = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  if (!s) return res([]);
  const v = s.getVoices(); if (v.length) return res(v);
  const t = setTimeout(() => res(s.getVoices()), 1200);
  s.addEventListener?.("voiceschanged", () => { clearTimeout(t); res(s.getVoices()); }, { once: true });
});

/** The best voice this device has for a language, or null when it has none (then we show subtitles only). */
export async function findVoice(lang: string): Promise<{ web?: SpeechSynthesisVoice; native?: boolean } | null> {
  const tag = speechTag(lang).toLowerCase(), b = base(speechTag(lang));
  if (nativeTts()) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      const { languages } = await TextToSpeech.getSupportedLanguages();
      return languages.some((l) => l.toLowerCase() === tag || base(l) === b) ? { native: true } : null;
    } catch { return null; }
  }
  const vs = await webVoices();
  const exact = vs.filter((v) => v.lang.toLowerCase().replace("_", "-") === tag);
  const pool = exact.length ? exact : vs.filter((v) => base(v.lang.replace("_", "-")) === b);
  if (!pool.length) return null;
  return { web: [...pool].sort((x, y) => Number(y.localService) - Number(x.localService))[0] };
}

/** Speeds a line up just enough to finish inside its time slot (never faster than 1.6x). */
export const rateFor = (text: string, seconds: number) => {
  const need = text.length / 15; // ~15 characters a second is a natural speaking pace
  return Math.min(1.6, Math.max(1, seconds > 0 ? need / seconds : 1));
};

async function say(text: string, lang: string, rate: number, voice: { web?: SpeechSynthesisVoice; native?: boolean }) {
  if (voice.native) {
    const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
    await TextToSpeech.stop().catch(() => undefined);
    void TextToSpeech.speak({ text, lang: speechTag(lang), rate, category: "playback" }).catch(() => undefined);
    return;
  }
  const s = window.speechSynthesis;
  s.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice.web) { u.voice = voice.web; u.lang = voice.web.lang; } else u.lang = speechTag(lang);
  u.rate = rate;
  s.speak(u);
}
export function hush() {
  try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  if (nativeTts()) void import("@capacitor-community/text-to-speech").then((m) => m.TextToSpeech.stop()).catch(() => undefined);
}

/**
 * Keeps the spoken translation in step with a video: each line is spoken as the video reaches it, nothing is spoken
 * while paused, seeking starts again from where you land, and the original sound is turned down (and put back after).
 */
export function attachDub(video: HTMLVideoElement, captions: Caption[], lang: string, voice: { web?: SpeechSynthesisVoice; native?: boolean } | null, speakLine = say) {
  const before = video.volume;
  if (voice) video.volume = Math.min(before, 0.15); // keep a little of the music and atmosphere under the voice
  let last: Caption | null = null;
  const onTime = () => {
    const c = activeCaption(captions, video.currentTime);
    if (!c || c === last || video.paused) return;
    last = c;
    if (voice) void speakLine(c.text, lang, rateFor(c.text, c.end - Math.max(c.start, video.currentTime)), voice);
  };
  const onPause = () => hush();
  const onSeek = () => { last = null; hush(); };
  const onEnd = () => { last = null; };
  video.addEventListener("timeupdate", onTime);
  video.addEventListener("pause", onPause);
  video.addEventListener("seeking", onSeek);
  video.addEventListener("ended", onEnd);
  video.addEventListener("play", onEnd);
  onTime();
  return () => {
    video.removeEventListener("timeupdate", onTime);
    video.removeEventListener("pause", onPause);
    video.removeEventListener("seeking", onSeek);
    video.removeEventListener("ended", onEnd);
    video.removeEventListener("play", onEnd);
    hush();
    video.volume = before;
  };
}
