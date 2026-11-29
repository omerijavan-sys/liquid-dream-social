import { useState } from "react";
import { translateText } from "@/services/auroraChatAi";

const cache = new Map<string, string>();

/** "Translate" under any text: English ⇄ Swahili/Sheng (or any language into English) with Aurora. */
const AiTranslate = ({ text, className = "" }: { text: string; className?: string }) => {
  const [out, setOut] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!text || text.trim().length < 3) return null;
  const go = async () => {
    if (out) { setOut(null); return; }
    const hit = cache.get(text); if (hit) { setOut(hit); return; }
    setBusy(true);
    try { const t = await translateText(text, "English (if it is already English, translate it into Swahili)"); cache.set(text, t); setOut(t); }
    catch { setOut("Couldn't translate right now."); }
    setBusy(false);
  };
  return (
    <span className={className}>
      <button type="button" onClick={(e) => { e.stopPropagation(); void go(); }} className="text-[11px] font-semibold text-primary/80 hover:underline">
        {busy ? "Translating…" : out ? "Hide translation" : "✨ Translate"}
      </button>
      {out && <span className="mt-0.5 block whitespace-pre-wrap text-xs italic text-foreground/75">{out}</span>}
    </span>
  );
};
export default AiTranslate;
