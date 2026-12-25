/** The language the app is shown in. "en" is the original, so nothing is translated. Kept on this device. */
const KEY = "pg_app_language";
export const EVENT = "primegram:language";

export function getAppLanguage(): string {
  try { return localStorage.getItem(KEY) || "en"; } catch { return "en"; }
}

/**
 * Sets <html lang> so screen readers and fonts follow. Runs before React renders. The layout stays left-to-right
 * (the app was built that way); Arabic, Hebrew or Urdu text still reads right-to-left within its own line.
 */
export function applyLanguageToDocument(code = getAppLanguage()) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = code;
}

export function setAppLanguage(code: string) {
  try { if (code === "en") localStorage.removeItem(KEY); else localStorage.setItem(KEY, code); } catch { /* private mode */ }
  applyLanguageToDocument(code);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: code }));
}

/** The language for spoken video translation: the app language, unless the person picked another one for videos. */
const VOICE_KEY = "pg_video_language";
export function getVideoLanguage(): string {
  try { return localStorage.getItem(VOICE_KEY) || getAppLanguage(); } catch { return getAppLanguage(); }
}
export function setVideoLanguage(code: string | null) {
  try { if (!code) localStorage.removeItem(VOICE_KEY); else localStorage.setItem(VOICE_KEY, code); } catch { /* private mode */ }
}
