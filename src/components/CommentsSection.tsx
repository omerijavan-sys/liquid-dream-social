import { useRoles } from "@/hooks/useRole";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Send, Trash2, Loader2, Heart, Pin, X } from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNowStrict } from "date-fns";
import { getBlockedIds } from "@/utils/blocks";
import AiTranslate from "@/components/AiTranslate";
import RichText from "@/components/RichText";
import { askAurora, previewForAI, safetyNote } from "@/services/auroraChatAi";
import GifPicker, { type Gif } from "@/features/gifs/GifPicker";

interface Comment {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
  parent_id: string | null;
  pinned_at: string | null;
  gif_url?: string | null;
  username?: string | null;
  avatar_url?: string | null;
}

/**
 * Comments, Instagram-style: one level of replies, likes, up to 3 pinned by the post's owner,
 * and the owner can remove any comment on their post. Restricted people and hidden words are
 * filtered by the database, so their comments never reach anyone else.
 */
const CommentsSection = ({ postId, postOwnerId, onCountChange }: { postId: string; postOwnerId?: string; onCountChange?: (n: number) => void }) => {
  const { user } = useAuth();
  const me = user?.id;
  const [comments, setComments] = useState<Comment[]>([]);
  const [likes, setLikes] = useState<Map<string, Set<string>>>(new Map());
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [openThreads, setOpenThreads] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [ideas, setIdeas] = useState<string[]>([]);
  const [thinking, setThinking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isOwner = !!me && me === postOwnerId;
  const { isModerator } = useRoles(); // admins can remove any comment

  // Aurora suggests friendly comments based on the post (its caption, or the photo itself) and what others said
  const suggest = async () => {
    setThinking(true);
    try {
      const { data: p } = await supabase.from("posts").select("caption, media_url, media_type").eq("id", postId).maybeSingle();
      let img: string | undefined;
      if (p?.media_url && p.media_type === "image") {
        try { const b = await (await fetch(p.media_url)).blob(); img = (await previewForAI(new File([b], "p.jpg", { type: b.type || "image/jpeg" }))) ?? undefined; } catch { /* caption only */ }
      }
      const raw = await askAurora(`Suggest 3 short, warm, natural comments (max 10 words each, 0-1 emoji) someone could leave on this post. Caption: "${p?.caption ?? ""}". Earlier comments: ${comments.slice(-5).map((c) => `"${c.content}"`).join(", ") || "none"}. Kenyan audience; English or light Sheng. Output only the 3 comments, one per line.`, "", img);
      setIdeas(raw.split("\n").map((s) => s.replace(/^[-*\d.)\s"]+|"$/g, "").trim()).filter(Boolean).slice(0, 3));
    } catch { toast.error("Aurora couldn't think of one right now"); }
    setThinking(false);
  };

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("post_comments").select("*").eq("post_id", postId).order("created_at", { ascending: true }).limit(500);
    if (error) { setLoading(false); return; }
    const blocked = await getBlockedIds();
    const rows = ((data ?? []) as Comment[]).filter((c) => !blocked.has(c.user_id)).map((c) => ({ ...c, parent_id: c.parent_id ?? null, pinned_at: c.pinned_at ?? null }));
    const ids = [...new Set(rows.map((c) => c.user_id))];
    const [profRes, likeRes] = await Promise.all([
      ids.length ? supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", ids) : Promise.resolve({ data: [] }),
      rows.length ? supabase.from("post_comment_likes").select("comment_id, user_id").in("comment_id", rows.map((c) => c.id)) : Promise.resolve({ data: [] }),
    ]);
    const prof = new Map(((profRes.data ?? []) as { user_id: string; username: string | null; display_name: string | null; avatar_url: string | null }[]).map((p) => [p.user_id, p]));
    const likeMap = new Map<string, Set<string>>();
    for (const l of (likeRes.data ?? []) as { comment_id: string; user_id: string }[]) {
      if (!likeMap.has(l.comment_id)) likeMap.set(l.comment_id, new Set());
      likeMap.get(l.comment_id)!.add(l.user_id);
    }
    const list = rows.map((c) => ({ ...c, username: prof.get(c.user_id)?.username || prof.get(c.user_id)?.display_name, avatar_url: prof.get(c.user_id)?.avatar_url ?? null }));
    setComments(list);
    setLikes(likeMap);
    onCountChange?.(list.length);
    setLoading(false);
  }, [postId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { void load(); }, [load]);

  const { top, replies } = useMemo(() => {
    const byParent = new Map<string, Comment[]>();
    const topLevel: Comment[] = [];
    for (const c of comments) {
      if (c.parent_id && comments.some((p) => p.id === c.parent_id)) {
        if (!byParent.has(c.parent_id)) byParent.set(c.parent_id, []);
        byParent.get(c.parent_id)!.push(c);
      } else topLevel.push(c);
    }
    topLevel.sort((a, b) => {
      if (!!a.pinned_at !== !!b.pinned_at) return a.pinned_at ? -1 : 1;
      if (a.pinned_at && b.pinned_at) return +new Date(a.pinned_at) - +new Date(b.pinned_at);
      return +new Date(a.created_at) - +new Date(b.created_at);
    });
    return { top: topLevel, replies: byParent };
  }, [comments]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = text.trim();
    if (!me) return toast.error("Sign in to comment");
    if (!content) return;
    if (content.length > 1000) return toast.error("Comment is too long");
    setSending(true);
    const note = await safetyNote(content);
    if (note && !window.confirm(`Aurora thinks this comment may hurt someone: ${note}.\n\nPost it anyway?`)) { setSending(false); return; }
    // Replies stay one level deep: replying to a reply answers its parent.
    const parent = replyTo ? (replyTo.parent_id ?? replyTo.id) : null;
    const row: Record<string, unknown> = { post_id: postId, user_id: me, content };
    if (parent) row.parent_id = parent;
    const { error } = await supabase.from("post_comments").insert(row as never);
    setSending(false);
    if (error) return toast.error("Couldn't post comment");
    if (parent) setOpenThreads((s) => new Set(s).add(parent));
    setText("");
    setReplyTo(null);
    void load();
  };

  const [gifOpen, setGifOpen] = useState(false);
  const sendGif = async (g: Gif) => {
    if (!me) { toast.error("Sign in to comment"); return; }
    const parent = replyTo ? (replyTo.parent_id ?? replyTo.id) : null;
    const row: Record<string, unknown> = { post_id: postId, user_id: me, content: "GIF", gif_url: g.url };
    if (parent) row.parent_id = parent;
    const { error } = await supabase.from("post_comments").insert(row as never);
    if (error) { toast.error("Couldn't post the GIF"); return; }
    if (parent) setOpenThreads((s) => new Set(s).add(parent));
    setReplyTo(null);
    void load();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("post_comments").delete().eq("id", id);
    if (error) return toast.error("Couldn't delete comment");
    void load();
  };

  const toggleLike = async (c: Comment) => {
    if (!me) return toast.error("Sign in to like comments");
    const has = likes.get(c.id)?.has(me) ?? false;
    setLikes((m) => { const n = new Map(m); const s = new Set(n.get(c.id) ?? []); if (has) s.delete(me); else s.add(me); n.set(c.id, s); return n; });
    const { error } = has
      ? await supabase.from("post_comment_likes").delete().eq("comment_id", c.id).eq("user_id", me)
      : await supabase.from("post_comment_likes").insert({ comment_id: c.id, user_id: me });
    if (error && !error.message.includes("duplicate")) { toast.error("Couldn't update like"); void load(); }
  };

  const togglePin = async (c: Comment) => {
    const { error } = await supabase.rpc("set_comment_pin", { p_comment: c.id, p_pinned: !c.pinned_at });
    if (error) return toast.error(error.message.includes("up to 3") ? "You can pin up to 3 comments" : "Couldn't pin the comment");
    toast.success(c.pinned_at ? "Comment unpinned" : "Comment pinned");
    void load();
  };

  const startReply = (c: Comment) => {
    setReplyTo(c);
    setText(`@${c.username || "user"} `);
    inputRef.current?.focus();
  };

  const row = (c: Comment, isReply = false) => {
    const likeSet = likes.get(c.id);
    const liked = !!me && !!likeSet?.has(me);
    const count = likeSet?.size ?? 0;
    return (
      <div key={c.id} className={`flex items-start gap-2 text-sm ${isReply ? "ml-9" : ""}`}>
        {c.avatar_url
          ? <img src={c.avatar_url} alt="" className="mt-0.5 h-7 w-7 shrink-0 rounded-full object-cover" />
          : <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold">{(c.username || "u")[0]?.toUpperCase()}</div>}
        <div className="min-w-0 flex-1 text-foreground/90">
          {c.pinned_at && <p className="mb-0.5 flex items-center gap-1 text-[11px] text-muted-foreground"><Pin className="h-3 w-3" />Pinned by author</p>}
          <p className="break-words">
            <span className="font-semibold">{c.username || "user"}</span>{c.user_id === postOwnerId && <span className="ml-1 text-[11px] text-muted-foreground">· Author</span>}{" "}
            {c.gif_url ? null : <><RichText text={c.content} /><AiTranslate text={c.content} className="ml-1" /></>}
          </p>
          {c.gif_url && <img src={c.gif_url} alt="GIF" loading="lazy" className="mt-1 max-h-40 rounded-lg" />}
          <div className="mt-0.5 flex items-center gap-3 text-xs text-muted-foreground">
            <span>{formatDistanceToNowStrict(new Date(c.created_at))}</span>
            {count > 0 && <span>{count} {count === 1 ? "like" : "likes"}</span>}
            <button type="button" onClick={() => startReply(c)} className="font-semibold">Reply</button>
            {isOwner && !isReply && <button type="button" onClick={() => void togglePin(c)} className="font-semibold">{c.pinned_at ? "Unpin" : "Pin"}</button>}
            {(me === c.user_id || isOwner || isModerator) && (
              <button type="button" onClick={() => void remove(c.id)} aria-label={me === c.user_id || isOwner ? "Delete comment" : "Admin: remove comment"} className={me === c.user_id || isOwner ? "" : "text-red-400"}><Trash2 className="h-3.5 w-3.5" /></button>
            )}
          </div>
        </div>
        <button type="button" onClick={() => void toggleLike(c)} aria-label={liked ? "Unlike comment" : "Like comment"} className="depth-press mt-1">
          <Heart className={`h-3.5 w-3.5 ${liked ? "fill-like text-like" : "text-muted-foreground"}`} />
        </button>
      </div>
    );
  };

  return (
    <div className="mt-3 space-y-3">
      {loading ? (
        <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
      ) : comments.length === 0 ? (
        <p className="text-xs text-muted-foreground">No comments yet. Be the first.</p>
      ) : (
        <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
          {top.map((c) => {
            const thread = replies.get(c.id) ?? [];
            const open = openThreads.has(c.id);
            return (
              <div key={c.id} className="space-y-2">
                {row(c)}
                {thread.length > 0 && (
                  <button type="button" onClick={() => setOpenThreads((s) => { const n = new Set(s); if (open) n.delete(c.id); else n.add(c.id); return n; })}
                    className="ml-9 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                    <span className="h-px w-6 bg-muted-foreground/50" />{open ? "Hide replies" : `View ${thread.length} ${thread.length === 1 ? "reply" : "replies"}`}
                  </button>
                )}
                {open && thread.map((r) => row(r, true))}
              </div>
            );
          })}
        </div>
      )}
      {ideas.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {ideas.map((i) => <button key={i} type="button" onClick={() => { setText(i); setIdeas([]); }} className="shrink-0 rounded-full bg-primary/15 px-3 py-1.5 text-xs text-primary">{i}</button>)}
        </div>
      )}
      {replyTo && (
        <div className="flex items-center justify-between rounded-lg bg-secondary/60 px-3 py-1.5 text-xs text-muted-foreground">
          Replying to {replyTo.username || "user"}
          <button type="button" onClick={() => { setReplyTo(null); setText(""); }} aria-label="Cancel reply"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      <GifPicker open={gifOpen} onClose={() => setGifOpen(false)} onPick={(g) => void sendGif(g)} />
      <form onSubmit={submit} className="flex items-center gap-2">
        <button type="button" disabled={thinking} onClick={() => void suggest()} aria-label="Suggest a comment with Aurora" className="depth-press text-base disabled:opacity-50">{thinking ? <Loader2 className="h-4 w-4 animate-spin" /> : "✨"}</button>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={replyTo ? "Add a reply…" : "Add a comment…"}
          aria-label={replyTo ? "Reply" : "Comment"}
          className="flex-1 rounded-full bg-muted px-4 py-2 text-sm text-foreground outline-none"
        />
        <button type="button" onClick={() => setGifOpen(true)} aria-label="Add a GIF" className="depth-press rounded-md border border-border px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">GIF</button>
        <button disabled={sending} aria-label="Post comment" className="depth-press text-primary">
          {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
        </button>
      </form>
    </div>
  );
};

export default CommentsSection;
