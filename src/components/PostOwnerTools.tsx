import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createCollection, listCollections, moveSaved, setSaved, type SavedCollection } from "@/lib/saves";

/** Edit a post's caption and alt text (the description screen readers read out). */
export const EditPostDialog = ({ open, onOpenChange, postId, caption, altText, showAlt, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; postId: string; caption: string; altText: string | null; showAlt: boolean;
  onSaved: (caption: string, alt: string | null) => void;
}) => {
  const [text, setText] = useState(caption);
  const [alt, setAlt] = useState(altText ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setText(caption); setAlt(altText ?? ""); } }, [open, caption, altText]);

  const save = async () => {
    setBusy(true);
    const patch: Record<string, unknown> = { caption: text.trim() };
    if (showAlt) patch.alt_text = alt.trim() || null;
    const { error } = await supabase.from("posts").update(patch as never).eq("id", postId);
    setBusy(false);
    if (error) { toast.error("Couldn't save your changes"); return; }
    onSaved(text.trim(), showAlt ? alt.trim() || null : altText);
    toast.success("Post updated");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Edit post</DialogTitle>
        <DialogDescription>Change the caption{showAlt ? " or add alt text" : ""}.</DialogDescription>
        <label className="text-xs font-medium text-muted-foreground" htmlFor="edit-caption">Caption</label>
        <Textarea id="edit-caption" value={text} onChange={(e) => setText(e.target.value)} maxLength={2200} rows={4} />
        {showAlt && (
          <>
            <label className="text-xs font-medium text-muted-foreground" htmlFor="edit-alt">Alt text</label>
            <Textarea id="edit-alt" value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={1000} rows={2}
              placeholder="Describe the photo for people who can't see it" />
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => void save()} disabled={busy}>{busy ? "Saving…" : "Done"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** Save a post into one of your collections, or start a new one. */
export const SaveToCollectionDialog = ({ open, onOpenChange, me, postId }: {
  open: boolean; onOpenChange: (o: boolean) => void; me: string; postId: string;
}) => {
  const [collections, setCollections] = useState<SavedCollection[]>([]);
  const [name, setName] = useState("");
  useEffect(() => { if (open) void listCollections(me).then(setCollections); }, [open, me]);

  const pick = async (id: string | null) => {
    try {
      await setSaved(me, postId, true);
      await moveSaved(me, postId, id);
      toast.success(id ? `Saved to ${collections.find((c) => c.id === id)?.name ?? "collection"}` : "Saved");
      onOpenChange(false);
    } catch { toast.error("Couldn't save to that collection"); }
  };
  const create = async () => {
    if (!name.trim()) return;
    try {
      const c = await createCollection(me, name);
      setName("");
      await pick(c.id);
    } catch (e) { toast.error((e as Error).message || "Couldn't create the collection"); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Save to collection</DialogTitle>
        <DialogDescription>Only you can see your saved posts and collections.</DialogDescription>
        <div className="max-h-64 space-y-1 overflow-y-auto">
          <button type="button" onClick={() => void pick(null)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary">
            All posts <Check className="h-4 w-4 opacity-40" />
          </button>
          {collections.map((c) => (
            <button key={c.id} type="button" onClick={() => void pick(c.id)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary">
              {c.name}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="New collection name" aria-label="New collection name"
            onKeyDown={(e) => { if (e.key === "Enter") void create(); }} />
          <Button onClick={() => void create()} disabled={!name.trim()}><Plus className="mr-1 h-4 w-4" />Create</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
