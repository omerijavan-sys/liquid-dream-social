import { useState } from "react";
import { translateText } from "@/services/auroraChatAi";
import { getAppLanguage } from "@/features/i18n/appLanguage";
import { languageByCode } from "@/features/i18n/languages";

const cache = new Map<string, string>();

/** "Translate" under people's words: into the language the app is set to (English ⇄ Swahili when the app is in English). */
const AiTranslate = ({ text, className = "" }: { text: string; className?: string }) => {
  const [out, setOut] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!text || text.trim().length < 3) return null;
  const go = async () => {
    if (out) { setOut(null); return; }
    const lang = getAppLanguage();
    const target = lang === "en" ? "English (if it is already English, translate it into Swahili)" : `${languageByCode(lang)?.name ?? lang} (language code ${lang})`;
    const key = `${lang}:${text}`;
    const hit = cache.get(key); if (hit) { setOut(hit); return; }
    setBusy(true);
    try { const t = await translateText(text, target); cache.set(key, t); setOut(t); }
    catch { setOut("Couldn't translate right now."); }
    setBusy(false);
  };
  return (
    <span className={className}>
      <button type="button" onClick={(e) => { e.stopPropagation(); void go(); }} className="text-[11px] font-semibold text-primary/80 hover:underline">
        {busy ? "Translating…" : out ? "Hide translation" : "✨ Translate"}
      </button>
      {out && <span translate="no" className="mt-0.5 block whitespace-pre-wrap text-xs italic text-foreground/75">{out}</span>}
    </span>
  );
};
export default AiTranslate;
