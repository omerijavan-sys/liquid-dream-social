import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { readContentPrefs } from "@/components/SettingsExtras";
import VideoThumb from "@/components/VideoThumb";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { isVideoMedia } from "@/utils/media";
import { fetchMemories, groupByYears, hideMemoriesToday, isHiddenToday, yearsAgoLabel, type Memory } from "./memories";

const Thumb = ({ m, className }: { m: Memory; className: string }) =>
  isVideoMedia(m.media_url) || m.kind === "reel"
    ? <VideoThumb src={m.media_url} poster={m.thumbnail_url} className={className} />
    : <img src={m.media_url} alt="" loading="lazy" className={className} />;

/** "On this day": your own posts, stories and reels from today's date in earlier years. Only you ever see this. */
const MemoriesCard = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<Memory[]>([]);
  const [hidden, setHidden] = useState(isHiddenToday);
  const [open, setOpen] = useState(false);
  const enabled = readContentPrefs().memoriesOn;

  useEffect(() => {
    if (!user || !enabled || hidden) { setItems([]); return; }
    let dead = false;
    void fetchMemories().then(rows => { if (!dead) setItems(rows); });
    return () => { dead = true; };
  }, [user?.id, enabled, hidden]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user || !enabled || hidden || items.length === 0) return null;
  const nearest = groupByYears(items)[0];
  const go = (m: Memory) => { setOpen(false); if (m.kind === "reel") navigate(`/reels?r=${m.id}`); else if (m.kind === "post") navigate(`/?post=${m.id}`); };

  return (
    <section aria-label="On this day" className="mx-3 mb-2 rounded-2xl border border-border/50 bg-card/60 p-3">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">On this day</p>
          <p className="text-xs text-muted-foreground">{items.length === 1 ? "A memory" : `${items.length} memories`} from {yearsAgoLabel(nearest.years)} and before. Only you can see this.</p>
        </div>
        <button type="button" aria-label="Hide memories for today" onClick={() => { hideMemoriesToday(); setHidden(true); }} className="text-muted-foreground"><X className="h-4 w-4" /></button>
      </div>
      <button type="button" onClick={() => setOpen(true)} className="mt-2 flex w-full gap-1.5 overflow-hidden rounded-xl" aria-label="See memories">
        {items.slice(0, 4).map(m => <div key={m.id} className="h-20 flex-1 overflow-hidden bg-black/30"><Thumb m={m} className="h-full w-full object-cover" /></div>)}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>On this day</DialogTitle>
            <DialogDescription>Your memories from today's date. Only you can see this.</DialogDescription>
          </DialogHeader>
          {groupByYears(items).map(g => (
            <div key={g.years} className="space-y-2">
              <p className="text-sm font-semibold text-foreground">{yearsAgoLabel(g.years)}</p>
              {g.items.map(m => (
                <button key={m.id} type="button" onClick={() => go(m)} disabled={m.kind === "story"} className="block w-full overflow-hidden rounded-xl bg-black/30 text-left">
                  <Thumb m={m} className="max-h-72 w-full object-cover" />
                  {(m.caption && m.caption !== "Story") && <p className="p-2 text-xs text-foreground">{m.caption}</p>}
                  <p className="px-2 pb-2 text-[11px] text-muted-foreground">{m.kind === "story" ? "Story" : m.kind === "reel" ? "Reel" : "Post"} · {new Date(m.created_at).toLocaleDateString()}</p>
                </button>
              ))}
            </div>
          ))}
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default MemoriesCard;
