import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BLANK_POSTER } from "@/lib/blankPoster";
import { isVideoMedia } from "@/utils/media";
import StoryPlayer from "./StoryPlayer";
import { createHighlight, deleteHighlight, getHighlights, getStoryArchive, type Highlight, type StoryItem } from "./storyData";

const Thumb = ({ story }: { story: StoryItem }) =>
  isVideoMedia(story.media_url) && !story.thumbnail_url
    ? <video src={story.media_url} poster={BLANK_POSTER} muted playsInline preload="metadata" className="h-full w-full object-cover" />
    : <img src={story.thumbnail_url || story.media_url} alt="" loading="lazy" className="h-full w-full object-cover" />;

/** Pick stories from your archive (expired ones included) and save them as a highlight on your profile. */
const NewHighlightDialog = ({ ownerId, open, onOpenChange, onCreated }: {
  ownerId: string; open: boolean; onOpenChange: (o: boolean) => void; onCreated: () => void;
}) => {
  const [archive, setArchive] = useState<StoryItem[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setArchive(null); setPicked([]); setTitle("");
    void getStoryArchive(ownerId).then(setArchive);
  }, [open, ownerId]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const save = async () => {
    if (!archive || !picked.length || !title.trim()) return;
    setSaving(true);
    try {
      // Oldest first, the order people watch them in.
      const chosen = archive.filter((s) => picked.includes(s.id)).sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
      await createHighlight(ownerId, title, chosen);
      toast.success("Highlight added to your profile");
      onOpenChange(false);
      onCreated();
    } catch (e) {
      toast.error((e as { message?: string })?.message || "Couldn't save the highlight");
    }
    setSaving(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>New highlight</DialogTitle></DialogHeader>
        <label htmlFor="highlight-title" className="text-xs font-medium text-muted-foreground">Name</label>
        <input id="highlight-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={30} placeholder="e.g. Travel"
          className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary" />
        <p className="text-xs text-muted-foreground">Choose stories from your archive. Stories in a highlight stay on your profile after 24 hours.</p>
        {archive === null ? (
          <div className="flex justify-center py-8 text-muted-foreground" role="status"><Loader2 className="h-5 w-5 animate-spin" /><span className="sr-only">Loading your stories</span></div>
        ) : archive.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">You haven't posted any stories yet.</p>
        ) : (
          <div className="grid grid-cols-3 gap-1">
            {archive.map((s) => {
              const on = picked.includes(s.id);
              return (
                <button key={s.id} type="button" onClick={() => toggle(s.id)} aria-pressed={on}
                  aria-label={`Story from ${new Date(s.created_at).toLocaleDateString()}`}
                  className={`relative aspect-[9/16] overflow-hidden rounded-lg bg-secondary ${on ? "ring-2 ring-primary" : ""}`}>
                  <Thumb story={s} />
                  <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white">{new Date(s.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
                  {on && <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="h-3 w-3" /></span>}
                </button>
              );
            })}
          </div>
        )}
        <Button onClick={() => void save()} disabled={saving || !picked.length || !title.trim()} className="w-full">
          {saving ? "Saving…" : picked.length ? `Add ${picked.length} ${picked.length === 1 ? "story" : "stories"}` : "Choose stories"}
        </Button>
      </DialogContent>
    </Dialog>
  );
};

/** The row of highlight circles under a profile's bio. The owner can add and delete highlights. */
const StoryHighlights = ({ userId, isOwner, className = "" }: { userId: string; isOwner: boolean; className?: string }) => {
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [playing, setPlaying] = useState<Highlight | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => { void getHighlights(userId).then(setHighlights); }, [userId]);
  useEffect(() => { load(); }, [load]);

  const remove = async (h: Highlight) => {
    if (!window.confirm(`Delete the "${h.title}" highlight? The stories stay in your archive.`)) return;
    try {
      await deleteHighlight(h.id);
      setPlaying(null);
      toast.success("Highlight deleted");
      load();
    } catch { toast.error("Couldn't delete the highlight"); }
  };

  if (!isOwner && highlights.length === 0) return null;
  return (
    <div className={className}>
      <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-none">
        {isOwner && (
          <button type="button" onClick={() => setCreating(true)} className="flex w-16 shrink-0 flex-col items-center gap-1">
            <span className="flex h-14 w-14 items-center justify-center rounded-full border border-dashed border-current/40 text-current"><Plus className="h-5 w-5" /></span>
            <span className="w-full truncate text-center text-[11px]">New</span>
          </button>
        )}
        {highlights.map((h) => (
          <button key={h.id} type="button" onClick={() => setPlaying(h)} aria-label={`Open ${h.title} highlight`} className="flex w-16 shrink-0 flex-col items-center gap-1">
            <span className="h-14 w-14 overflow-hidden rounded-full border-2 border-white/20 bg-secondary p-0.5">
              <span className="block h-full w-full overflow-hidden rounded-full">
                {h.cover_url && !isVideoMedia(h.cover_url) ? <img src={h.cover_url} alt="" className="h-full w-full object-cover" /> : <Thumb story={h.stories[0]} />}
              </span>
            </span>
            <span className="w-full truncate text-center text-[11px]">{h.title}</span>
          </button>
        ))}
      </div>
      {isOwner && <NewHighlightDialog ownerId={userId} open={creating} onOpenChange={setCreating} onCreated={load} />}
      {playing && (
        <StoryPlayer stories={playing.stories} title={playing.title} onClose={() => setPlaying(null)}
          actions={isOwner ? (
            <Button variant="secondary" size="icon" aria-label="Delete highlight" onClick={() => void remove(playing)} className="h-8 w-8 rounded-full"><Trash2 /></Button>
          ) : undefined} />
      )}
    </div>
  );
};

export default StoryHighlights;
