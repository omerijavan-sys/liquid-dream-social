import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Film, Hash, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import GlassTabBar from "@/components/GlassTabBar";
import VideoThumb from "@/components/VideoThumb";
import MediaViewer from "@/components/MediaViewer";
import { extractHashtags } from "@/components/RichText";
import { getBlockedIds } from "@/utils/blocks";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase.from.bind(supabase) as unknown as (t: string) => any;

type TagPost = { id: string; user_id: string; caption: string | null; media_url: string | null; media_type: string | null; thumbnail_url: string | null; likes_count: number; views_count: number; created_at: string };

/** Every post with a hashtag, newest first, like Instagram's hashtag pages. */
const HashtagPage = () => {
  const { tag = "" } = useParams();
  const navigate = useNavigate();
  const clean = decodeURIComponent(tag).replace(/^#/, "").toLowerCase();
  const [posts, setPosts] = useState<TagPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<TagPost | null>(null);
  const { user } = useAuth();
  const me = user?.id;
  const [followed, setFollowed] = useState(false);
  const [followers, setFollowers] = useState<number | null>(null);
  const followable = /^[a-z0-9_]{1,60}$/.test(clean);
  useEffect(() => {
    if (!followable) return;
    void (supabase.rpc as unknown as (f: string, a: object) => PromiseLike<{ data: number | null }>)("hashtag_follower_count", { _tag: clean }).then(({ data }) => setFollowers(data ?? 0));
    if (me) void db("hashtag_follows").select("tag").eq("user_id", me).eq("tag", clean).maybeSingle().then(({ data }: { data: unknown }) => setFollowed(!!data));
  }, [clean, me, followable]);
  const toggleFollow = async () => {
    if (!me) return;
    const next = !followed;
    setFollowed(next);
    setFollowers((n) => Math.max(0, (n ?? 0) + (next ? 1 : -1)));
    const { error } = next ? await db("hashtag_follows").insert({ user_id: me, tag: clean }) : await db("hashtag_follows").delete().eq("user_id", me).eq("tag", clean);
    if (error) { setFollowed(!next); setFollowers((n) => Math.max(0, (n ?? 0) + (next ? -1 : 1))); toast.error("Couldn't update this hashtag"); return; }
    if (next) toast.success(`You'll see #${clean} posts in your feed`);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void (async () => {
      const safe = clean.replace(/[%_,()\\]/g, "");
      const [{ data }, blocked] = await Promise.all([
        supabase.from("posts").select("id, user_id, caption, media_url, media_type, thumbnail_url, likes_count, views_count, created_at")
          .ilike("caption", `%#${safe}%`).neq("media_type", "story").eq("is_adult", false)
          .order("created_at", { ascending: false }).limit(150),
        getBlockedIds(),
      ]);
      if (cancelled) return;
      // ilike also matches longer tags (#art in #artist), so check the exact tag.
      setPosts(((data ?? []) as TagPost[]).filter((p) => !blocked.has(p.user_id) && extractHashtags(p.caption ?? "").includes(clean)));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [clean]);

  return (
    <div className="min-h-screen bg-background pb-24">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border/40 bg-background/90 px-3 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back" className="depth-press"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-base font-semibold text-foreground">#{clean}</h1>
      </header>
      <div className="flex items-center gap-4 px-4 py-5">
        <div className="flex h-20 w-20 items-center justify-center rounded-full border border-border bg-secondary"><Hash className="h-9 w-9 text-foreground" /></div>
        <div>
          <p className="text-lg font-bold text-foreground">#{clean}</p>
          <p className="text-sm text-muted-foreground">{loading ? "…" : `${posts.length.toLocaleString()} ${posts.length === 1 ? "post" : "posts"}`}{followers ? ` · ${followers.toLocaleString()} ${followers === 1 ? "follower" : "followers"}` : ""}</p>
          {followable && me && (
            <button type="button" onClick={() => void toggleFollow()} aria-pressed={followed}
              className={`mt-2 rounded-lg px-5 py-1.5 text-sm font-semibold ${followed ? "bg-secondary text-foreground" : "bg-primary text-primary-foreground"}`}>
              {followed ? "Following" : "Follow"}
            </button>
          )}
        </div>
      </div>
      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : posts.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm text-muted-foreground">No posts with #{clean} yet. Add it to a caption to start it.</p>
      ) : (
        <div className="grid grid-cols-3 gap-0.5">
          {posts.map((p) => (
            <button key={p.id} type="button" onClick={() => setOpen(p)} aria-label="Open post" className="relative aspect-square overflow-hidden bg-secondary">
              {p.media_type === "video" ? <VideoThumb src={p.media_url ?? ""} poster={p.thumbnail_url} /> : p.media_url ? <img src={p.media_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <p className="line-clamp-5 p-2 text-left text-[11px] text-foreground">{p.caption}</p>}
              {p.media_type === "video" && <Film className="absolute right-2 top-2 h-4 w-4 text-white drop-shadow" />}
            </button>
          ))}
        </div>
      )}
      <MediaViewer onClose={() => setOpen(null)} post={open ? { id: open.id, user_id: open.user_id, media_url: open.media_url, media_type: open.media_type, caption: open.caption, likes_count: open.likes_count, views_count: open.views_count } : null} />
      <GlassTabBar />
    </div>
  );
};

export default HashtagPage;
