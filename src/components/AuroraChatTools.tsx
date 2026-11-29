import { useState } from "react";
import { Sparkles, Languages, FileText, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { smartReplies, summarizeChat, translateText, type ChatLine } from "@/services/auroraChatAi";

/** Aurora helpers above the composer: smart replies, summarize, translate the latest incoming message. */
const AuroraChatTools = ({ lines, otherName, onPick }: { lines: ChatLine[]; otherName: string; onPick: (t: string) => void }) => {
  const [busy, setBusy] = useState<"" | "r" | "s" | "t">("");
  const [replies, setReplies] = useState<string[]>([]);
  const [panel, setPanel] = useState<string>("");
  if (!lines.length) return null;
  const lastIn = [...lines].reverse().find((l) => !l.mine)?.text;
  const run = async (k: "r" | "s" | "t") => {
    setBusy(k); setPanel("");
    try {
      if (k === "r") setReplies(await smartReplies(lines, otherName));
      if (k === "s") setPanel(await summarizeChat(lines, otherName));
      if (k === "t") { if (!lastIn) { toast("Nothing from them to translate yet."); return; } setPanel(`${lastIn}\n→ ${await translateText(lastIn, "English (if it is already English, translate into Swahili)")}`); }
    } catch (e) { toast.error(e instanceof Error ? e.message : "Aurora couldn't do that."); }
    finally { setBusy(""); }
  };
  const chip = "depth-press flex shrink-0 items-center gap-1 rounded-full border border-amber-200/25 bg-black/50 px-3 py-1.5 text-xs text-amber-100 disabled:opacity-60";
  return (
    <div className="mb-1.5 space-y-1.5">
      {panel && (
        <div className="relative whitespace-pre-wrap rounded-2xl border border-amber-200/20 bg-black/70 p-3 pr-8 text-xs text-amber-50 backdrop-blur-xl">
          {panel}
          <button aria-label="Dismiss" onClick={() => setPanel("")} className="absolute right-2 top-2"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {replies.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto">
          {replies.map((r) => <button key={r} onClick={() => { onPick(r); setReplies([]); }} className={chip}>{r}</button>)}
        </div>
      )}
      <div className="flex gap-1.5 overflow-x-auto">
        <button disabled={!!busy} onClick={() => run("r")} className={chip}>{busy === "r" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}Smart replies</button>
        <button disabled={!!busy} onClick={() => run("s")} className={chip}>{busy === "s" ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileText className="h-3 w-3" />}Summarize</button>
        <button disabled={!!busy} onClick={() => run("t")} className={chip}>{busy === "t" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Languages className="h-3 w-3" />}Translate</button>
      </div>
    </div>
  );
};
export default AuroraChatTools;
