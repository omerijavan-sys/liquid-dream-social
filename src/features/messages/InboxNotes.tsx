import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type Note = { user_id: string; content: string; created_at: string; name: string; avatar_url: string | null };
const DAY = 24 * 60 * 60 * 1000;

/**
 * Notes, like Instagram's: a short line (60 characters) above your inbox for 24 hours.
 * Shown to people who can see your content; tap someone's note to reply in a message.
 */
const InboxNotes = ({ me, onOpenChat }: { me: string; onOpenChat: (userId: string, prefill: string) => void }) => {
  const [mine, setMine] = useState<Note | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [myAvatar, setMyAvatar] = useState<string | null>(null);

  const load = useCallback(async () => {
    const since = new Date(Date.now() - DAY).toISOString();
    const { data: follows } = await supabase.from("follows").select("following_id").eq("follower_id", me).limit(1000);
    const ids = [me, ...(follows ?? []).map((f) => f.following_id)];
    const { data, error } = await supabase.from("user_notes").select("user_id, content, created_at").in("user_id", ids).gte("created_at", since);
    if (error) return; // notes aren't available yet
    const { data: profiles } = await supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", [...new Set([me, ...(data ?? []).map((n) => n.user_id)])]);
    const byId = new Map((profiles ?? []).map((p) => [p.user_id, p]));
    setMyAvatar(byId.get(me)?.avatar_url ?? null);
    const all = (data ?? []).map((n) => ({ ...n, name: byId.get(n.user_id)?.username || byId.get(n.user_id)?.display_name || "Member", avatar_url: byId.get(n.user_id)?.avatar_url ?? null }));
    setMine(all.find((n) => n.user_id === me) ?? null);
    setNotes(all.filter((n) => n.user_id !== me).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
  }, [me]);
  useEffect(() => { void load(); }, [load]);

  const share = async () => {
    const content = draft.trim();
    if (!content) return;
    // A new note replaces the old one and starts a fresh 24 hours.
    const { error } = await supabase.from("user_notes").upsert({ user_id: me, content, created_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) { toast.error("Couldn't share your note"); return; }
    setEditing(false);
    toast.success("Note shared for 24 hours");
    void load();
  };
  const remove = async () => {
    const { error } = await supabase.from("user_notes").delete().eq("user_id", me);
    if (error) { toast.error("Couldn't delete your note"); return; }
    setMine(null); setEditing(false);
  };

  const bubble = (avatar: string | null, label: string, text: string | null, onClick: () => void, add = false) => (
    <button type="button" onClick={onClick} className="flex w-20 shrink-0 flex-col items-center gap-1 pt-7 text-center">
      <span className="relative">
        {text && (
          <span className="absolute -top-7 left-1/2 z-10 max-w-[5.5rem] -translate-x-1/2 truncate rounded-2xl bg-white/90 px-2 py-1 text-[11px] font-medium text-black shadow">{text}</span>
        )}
        <span className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-white/10 text-lg font-bold text-amber-100">
          {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : label[0]?.toUpperCase()}
        </span>
        {add && <span className="absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#050505] bg-amber-300 text-black"><Plus className="h-3 w-3" /></span>}
      </span>
      <span className="w-full truncate text-[11px] text-white/60">{label}</span>
    </button>
  );

  return (
    <>
      <div className="relative z-10 flex gap-1 overflow-x-auto px-3 pb-1 scrollbar-none" aria-label="Notes">
        {bubble(myAvatar, "Your note", mine?.content ?? null, () => { setDraft(mine?.content ?? ""); setEditing(true); }, !mine)}
        {notes.map((n) => bubble(n.avatar_url, n.name, n.content, () => onOpenChat(n.user_id, `Replying to your note "${n.content}": `)))}
      </div>
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>
          <DialogTitle>{mine ? "Your note" : "New note"}</DialogTitle>
          <DialogDescription>Share a thought for 24 hours. People who can see your content see it above their messages.</DialogDescription>
          <input value={draft} onChange={(e) => setDraft(e.target.value.slice(0, 60))} placeholder="Share a thought…" aria-label="Note"
            className="w-full rounded-xl bg-secondary/50 px-3 py-3 text-center text-sm text-foreground outline-none" />
          <p className="text-right text-[11px] text-muted-foreground">{draft.length}/60</p>
          <div className="flex justify-between gap-2">
            {mine ? <Button variant="ghost" className="text-destructive" onClick={() => void remove()}>Delete note</Button> : <span />}
            <Button onClick={() => void share()} disabled={!draft.trim()}>Share</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default InboxNotes;
