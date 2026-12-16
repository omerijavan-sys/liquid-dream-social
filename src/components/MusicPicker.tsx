import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Disc3, Globe, Loader2, Music, Search, TrendingUp, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { searchGlobalMusic, getGlobalTrendingMusic } from "@/services/GlobalMusicService";
import { resolveSongSource } from "@/services/SongSource";
import { toast } from "sonner";

export interface PickedTrack {
  title: string;
  artist: string;
  artUrl?: string | null;
  streamUrl?: string | null;
  youtubeId?: string | null;
}

const MusicPicker = ({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (t: PickedTrack) => void;
}) => {
  const [q, setQ] = useState("");
  const [source, setSource] = useState<"global" | "chart">("global");
  const [results, setResults] = useState<PickedTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [picking, setPicking] = useState<number | null>(null);
  // Find where the song plays from before handing it over, so the post saves it and the song starts on time.
  const pick = async (t: PickedTrack, i: number) => {
    setPicking(i);
    try {
      const src = await resolveSongSource(t);
      if (!src) { toast.error("This song can't be played right now. Try another one."); return; }
      onPick({ ...t, streamUrl: src });
      onClose();
    } finally { setPicking(null); }
  };

  useEffect(() => {
    if (!open) {
      setLoading(false);
      return;
    }
    setSearchError(null);
    if (source === "chart") {
      let dead = false;
      setLoading(true);
      void getGlobalTrendingMusic(30).then((list) => {
        if (dead) return;
        setResults(list.map((t) => ({ title: t.title, artist: t.artist, youtubeId: t.id })));
        setLoading(false);
      }).catch(() => { if (!dead) setLoading(false); });
      return () => { dead = true; };
    }
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setResults([]);
    setLoading(true);
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const tracks = await searchGlobalMusic(term, 25);
        if (cancelled) return;
        setResults(tracks.map(track => ({
          title: track.title,
          artist: track.artist,
          artUrl: track.artwork,
          streamUrl: track.streamUrl,
        })));
      } catch (error) {
        if (cancelled) return;
        setResults([]);
        setSearchError(error instanceof Error ? error.message : "Music search failed");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, source, open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[120] lg-scrim flex items-end sm:items-center sm:justify-center"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 120, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 120, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="w-full sm:max-w-md h-[80vh] liquid-glass-elevated rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 p-4 relative z-10">
              <div className="w-10 h-10 rounded-2xl bg-primary/10 flex items-center justify-center">
                <Music className="w-5 h-5 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-headline text-foreground font-semibold">Background Track</p>
                <p className="text-caption text-muted-foreground">Search tracks in Audius's global catalog</p>
              </div>
              <button
                onClick={onClose}
                aria-label="Close"
                className="depth-press w-8 h-8 rounded-full liquid-glass-subtle flex items-center justify-center"
              >
                <X className="w-4 h-4 text-foreground" />
              </button>
            </div>

            <div className="px-4 pb-3 flex gap-2 relative z-10">
              <button
                onClick={() => setSource("global")}
                className={`depth-press flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  source === "global" ? "bg-primary text-primary-foreground" : "liquid-glass-subtle text-foreground"
                }`}
              >
                <Globe className="w-3.5 h-3.5" /> Global
              </button>
              <button
                onClick={() => setSource("chart")}
                className={`depth-press flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  source === "chart" ? "bg-primary text-primary-foreground" : "liquid-glass-subtle text-foreground"
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" /> Primegram Chart
              </button>
            </div>

            {source === "global" && (
              <div className="px-4 pb-2 relative z-10">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search any song, artist or genre…"
                    className="pl-9 rounded-2xl bg-secondary/60 border-0"
                    autoFocus
                  />
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-1.5 relative z-10">
              {loading && (
                <div className="flex items-center justify-center py-10 gap-2 text-muted-foreground text-sm">
                  <Loader2 className="w-4 h-4 animate-spin" /> Searching the world's music…
                </div>
              )}
              {!loading && source === "global" && q.trim().length < 2 && (
                <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
                  <Disc3 className="w-10 h-10 text-primary/60 mb-2" />
                  <p className="text-sm">Type a song name to search millions of tracks worldwide.</p>
                </div>
              )}
              {!loading && searchError && (
                <p role="alert" className="py-8 text-center text-sm text-destructive">{searchError}</p>
              )}
              {!loading &&
                results.map((t, i) => (
                  <motion.button
                    key={`${t.title}-${t.artist}-${i}`}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: Math.min(i * 0.02, 0.3) }}
                    onClick={() => void pick(t, i)}
                    disabled={picking !== null}
                    className="w-full flex items-center gap-3 p-2.5 rounded-2xl hover:bg-secondary/60 text-left disabled:opacity-60"
                  >
                    {t.artUrl ? (
                      <img src={t.artUrl} alt="" className="w-11 h-11 rounded-xl object-cover bg-secondary" />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                        <Music className="w-5 h-5 text-primary" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{t.title}</p>
                      <p className="text-caption text-muted-foreground truncate">{t.artist}</p>
                      {picking === i && <p className="text-caption text-primary">Getting the song ready…</p>}
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">Add</span>
                  </motion.button>
                ))}
              {!loading && !searchError && results.length === 0 && (source === "chart" || q.trim().length >= 2) && (
                <p className="text-center text-sm text-muted-foreground py-10">No tracks found. Try another search.</p>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default MusicPicker;
