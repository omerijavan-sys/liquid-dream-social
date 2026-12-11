import { useEffect, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export type Gif = { id: string; url: string; preview: string; width: number; height: number };

/** Searches GIFs through the gif-search function (trending when the box is empty). */
export const searchGifs = async (q: string): Promise<{ gifs: Gif[]; off: boolean }> => {
  const { data, error } = await supabase.functions.invoke("gif-search", { body: { q, limit: 24 } });
  if (error) {
    const status = (error as { context?: { status?: number } }).context?.status;
    return { gifs: [], off: status === 503 };
  }
  return { gifs: ((data as { gifs?: Gif[] } | null)?.gifs ?? []), off: false };
};

/** A bottom sheet of GIFs: tap one to send it. */
const GifPicker = ({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (g: Gif) => void }) => {
  const [q, setQ] = useState("");
  const [gifs, setGifs] = useState<Gif[]>([]);
  const [loading, setLoading] = useState(false);
  const [off, setOff] = useState(false);
  useEffect(() => {
    if (!open) return;
    let dead = false;
    setLoading(true);
    const t = window.setTimeout(() => {
      void searchGifs(q.trim()).then(r => { if (!dead) { setGifs(r.gifs); setOff(r.off); setLoading(false); } });
    }, q ? 300 : 0);
    return () => { dead = true; window.clearTimeout(t); };
  }, [q, open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50" onClick={onClose}>
      <div onClick={e => e.stopPropagation()} className="flex max-h-[70vh] w-full max-w-md flex-col rounded-t-3xl border border-white/10 bg-[#0b0c0f] p-3 safe-area-bottom">
        <div className="mb-2 flex items-center gap-2">
          <label className="flex flex-1 items-center gap-2 rounded-full bg-white/10 px-3 py-2">
            <Search className="h-4 w-4 text-white/50" />
            <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search GIFs" aria-label="Search GIFs" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/40" />
          </label>
          <button onClick={onClose} aria-label="Close GIFs" className="rounded-full p-2 text-white/70"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-[12rem] flex-1 overflow-y-auto">
          {loading ? <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-white/60" /></div>
            : off ? <p className="px-4 py-10 text-center text-sm text-white/60">GIFs aren't switched on yet. Primegram's team needs to add a GIF key.</p>
            : gifs.length === 0 ? <p className="py-10 text-center text-sm text-white/60">No GIFs found.</p>
            : (
              <div className="columns-3 gap-1.5">
                {gifs.map(g => (
                  <button key={g.id} onClick={() => { onPick(g); onClose(); }} className="mb-1.5 block w-full overflow-hidden rounded-lg bg-white/5">
                    <img src={g.preview} alt="GIF" loading="lazy" className="w-full" style={{ aspectRatio: `${g.width} / ${g.height}` }} />
                  </button>
                ))}
              </div>
            )}
        </div>
        <p className="pt-1 text-center text-[10px] text-white/35">Powered by GIPHY</p>
      </div>
    </div>
  );
};
export default GifPicker;
