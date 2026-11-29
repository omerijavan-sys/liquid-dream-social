import { useState } from "react";
import { transcribe } from "@/services/auroraChatAi";

const cache = new Map<string, string>();

/** "Show text" under a voice note: Aurora writes out what was said (any language). */
const VoiceNoteText = ({ url }: { url: string }) => {
  const [text, setText] = useState<string | null>(cache.get(url) ?? null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const blob = await (await fetch(url)).blob();
      const t = (await transcribe(blob)) || "(no words heard)";
      cache.set(url, t); setText(t);
    } catch { setText("Couldn't turn this into text."); }
    setBusy(false);
  };
  if (text) return <p className="mt-1 max-w-[16rem] whitespace-pre-wrap text-xs italic opacity-85">“{text}”</p>;
  return <button type="button" onClick={() => void go()} className="mt-1 block text-[11px] font-semibold opacity-80 hover:underline">{busy ? "Listening…" : "✨ Show text"}</button>;
};
export default VoiceNoteText;
