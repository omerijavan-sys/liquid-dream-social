import { useState } from "react";
import { toast } from "sonner";
import { aiBios } from "@/services/auroraChatAi";

/** "Write my bio with Aurora": turns a few words about you into three bio options. */
const AiBioHelper = ({ name, current, onPick }: { name: string; current: string; onPick: (b: string) => void }) => {
  const [busy, setBusy] = useState(false);
  const [opts, setOpts] = useState<string[]>([]);
  const go = async () => {
    setBusy(true);
    try { const b = await aiBios(current, name); if (b.length) setOpts(b); else toast.error("Aurora couldn't write one right now"); }
    catch { toast.error("Aurora couldn't write one right now"); }
    setBusy(false);
  };
  return (
    <div className="mt-2">
      <button type="button" onClick={() => void go()} disabled={busy} className="depth-press rounded-full bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary disabled:opacity-60">
        {busy ? "Aurora is writing…" : current.trim() ? "✨ Rewrite my bio with Aurora" : "✨ Write my bio with Aurora"}
      </button>
      {!current.trim() && !opts.length && <p className="mt-1 text-[11px] text-muted-foreground">Tip: type a few words about yourself first (what you do, what you love) for a better bio.</p>}
      <div className="mt-2 flex flex-col gap-1.5">
        {opts.map((o) => <button key={o} type="button" onClick={() => { onPick(o); setOpts([]); }} className="rounded-xl bg-secondary/50 px-3 py-2 text-left text-xs">{o}</button>)}
      </div>
    </div>
  );
};
export default AiBioHelper;
