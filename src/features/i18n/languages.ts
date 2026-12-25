/**
 * Every language PrimeGram can be shown in: all ISO 639-1 languages plus a few widely spoken ones that only have
 * three-letter codes. Names come from the browser (Intl.DisplayNames), each in its own language and in English.
 */
const CODES = (
  "aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu " +
  "fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn " +
  "ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os " +
  "pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw " +
  "ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu " +
  // widely spoken, no two-letter code; Chinese in both scripts
  "fil yue ceb haw hmn kam luo kln mas guz luy mer kri pcm zh-Hant"
).split(" ");

/** Written right to left. */
const RTL = new Set(["ar", "dv", "fa", "he", "ks", "ku", "ps", "sd", "ug", "ur", "yi"]);
export const isRtl = (code: string) => RTL.has(code.split("-")[0]);

const names = (locale: string) => { try { return new Intl.DisplayNames([locale], { type: "language", fallback: "none" }); } catch { return null; } };
const english = names("en");

export type Language = { code: string; name: string; native: string };

let cache: Language[] | null = null;
export function allLanguages(): Language[] {
  if (cache) return cache;
  cache = CODES.map((code) => {
    const name = english?.of(code) ?? code;
    let native = name;
    try { native = names(code)?.of(code) ?? name; } catch { /* unknown to this browser */ }
    native = native.charAt(0).toLocaleUpperCase(code) + native.slice(1);
    return { code, name, native };
  }).sort((a, b) => a.name.localeCompare(b.name, "en"));
  return cache;
}

export const languageByCode = (code: string) => allLanguages().find((l) => l.code === code);

/** Matches the English name, the native name or the code. */
export function searchLanguages(q: string): Language[] {
  const s = q.trim().toLowerCase();
  if (!s) return allLanguages();
  return allLanguages().filter((l) => l.name.toLowerCase().includes(s) || l.native.toLowerCase().includes(s) || l.code.toLowerCase() === s);
}

/** The phone's language, if we have it (used to suggest one, never to switch automatically). */
export function deviceLanguage(): string | null {
  const list = typeof navigator === "undefined" ? [] : [...(navigator.languages ?? []), navigator.language].filter(Boolean);
  for (const tag of list) {
    const base = tag.toLowerCase().split("-")[0];
    if (tag.toLowerCase().startsWith("zh-hant") || /^zh-(tw|hk|mo)/i.test(tag)) return "zh-Hant";
    if (CODES.includes(base)) return base;
  }
  return null;
}
