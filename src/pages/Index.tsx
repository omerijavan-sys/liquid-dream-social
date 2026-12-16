import HomeReelCard from "@/components/HomeReelCard";
import { dropDeadMedia, postMediaUrls } from "@/lib/oldMedia";
import { useState, useEffect, useRef, useCallback } from "react";
import TopNavBar, { type FeedMode } from "@/components/TopNavBar";
import GlassTabBar from "@/components/GlassTabBar";
import { FeedSkeleton } from "@/components/PostSkeleton";
import { getBlockedIds } from "@/utils/blocks";
import SuggestedPeopleStrip from "@/components/SuggestedPeopleStrip";
import SuggestedReelsStrip from "@/components/SuggestedReelsStrip";
import { listIds } from "@/lib/people";
import { supabase as sb } from "@/integrations/supabase/client";
import { useCoverBackfill } from "@/hooks/useCoverBackfill";
import StoriesBar from "@/components/StoriesBar";
import UploadStrip from "@/components/UploadStrip";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import FloatingActions from "@/components/FloatingActions";
import FeedPost from "@/components/FeedPost";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { timeAgo } from "@/utils/timeAgo";
import { CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import MediaViewer, { type ViewerPost } from "@/components/MediaViewer";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { extractHashtags } from "@/components/RichText";

const FEED_PAGE_SIZE = 20;
const MODE_KEY = "primegram:feedMode";

/** People you muted (posts) are left out of the feed; they aren't told. */
const getMutedPostIds = async (me: string): Promise<Set<string>> => {
  const { data, error } = await sb.from("user_mutes").select("muted_id, mute_posts").eq("owner_id", me);
  if (error) return new Set();
  return new Set((data ?? []).filter((m) => m.mute_posts !== false).map((m) => m.muted_id));
};

/** /?post=<id> (share links, notifications, your activity) opens that post on top of Home. */
const PostDeepLink = () => {
  const [params, setParams] = useSearchParams();
  const id = params.get("post");
  const [post, setPost] = useState<ViewerPost | null>(null);
  useEffect(() => {
    if (!id) { setPost(null); return; }
    let cancelled = false;
    void sb.from("posts").select("id, user_id, media_url, media_type, caption, likes_count, views_count").eq("id", id).maybeSingle().then(({ data }) => {
      if (cancelled) return;
      if (!data) { toast.error("This post isn't available"); setParams({}, { replace: true }); return; }
      setPost(data);
    });
    return () => { cancelled = true; };
  }, [id, setParams]);
  return <MediaViewer post={post} onClose={() => { setPost(null); setParams({}, { replace: true }); }} />;
};

const Index = () => {
  const [feedMode, setFeedModeState] = useState<FeedMode>(() => {
    const saved = localStorage.getItem(MODE_KEY);
    return saved === "following" || saved === "favorites" ? saved : "for_you";
  });
  const setFeedMode = (m: FeedMode) => { localStorage.setItem(MODE_KEY, m); setFeedModeState(m); window.scrollTo({ top: 0 }); };
  const [posts, setPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(true);
  const { user } = useAuth();
  const currentUserId = user?.id;
  useCoverBackfill(currentUserId);
  const pageRef = useRef(0);
  const loadingRef = useRef(false);
  const pendingRefreshRef = useRef(false);
  const hasMoreRef = useRef(true);
  const endRef = useRef<HTMLDivElement>(null);

  const fetchPosts = useCallback(async (reset = false) => {
    if (loadingRef.current) {
      if (reset) pendingRefreshRef.current = true;
      return;
    }
    if (!reset && !hasMoreRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    if (reset) {
      pageRef.current = 0;
      hasMoreRef.current = true;
      setHasMore(true);
    }
    const page = reset ? 0 : pageRef.current;
    try {
      const reelsPromise = page === 0 && feedMode === "for_you"
        ? supabase.from("reels").select("*").is("source_post_id", null).order("created_at", { ascending: false }).limit(15)
        : Promise.resolve({ data: [] as any[] });
      const [{ data: follows, error: followsError }, { data: reelRows }, muted, favorites] = await Promise.all([
        currentUserId
          ? supabase.from("follows").select("following_id").eq("follower_id", currentUserId)
          : Promise.resolve({ data: [], error: null }),
        reelsPromise,
        currentUserId ? getMutedPostIds(currentUserId) : Promise.resolve(new Set<string>()),
        currentUserId && feedMode === "favorites" ? listIds(currentUserId, "user_favorites").catch(() => new Set<string>()) : Promise.resolve(new Set<string>()),
      ]);
      if (followsError) throw followsError;
      const followedIds = [...new Set((follows ?? []).map(follow => follow.following_id))];
      // For you: newest first, mixing everyone, people you follow and what's trending. Following / Favorites: only those people, newest first.
      const onlyIds = feedMode === "following" ? [...followedIds, ...(currentUserId ? [currentUserId] : [])] : feedMode === "favorites" ? [...favorites] : null;
      let base = supabase.from("posts").select("*").neq("media_type", "story").eq("is_adult", false);
      if (onlyIds) base = base.in("user_id", onlyIds.length ? onlyIds : ["00000000-0000-0000-0000-000000000000"]);
      const { data, error } = await base.order("created_at", { ascending: false }).range(page * FEED_PAGE_SIZE, page * FEED_PAGE_SIZE + FEED_PAGE_SIZE - 1);
      if (error) throw error;
      const followedPostResult = page === 0 && !onlyIds && followedIds.length
        ? await supabase.from("posts").select("*").in("user_id", followedIds).neq("media_type", "story").eq("is_adult", false).order("created_at", { ascending: false }).limit(FEED_PAGE_SIZE)
        : { data: [] as typeof data, error: null };
      if (followedPostResult.error) throw followedPostResult.error;
      // Trending people: the most-liked posts of the last few days join For you (still placed by when they were posted).
      const trendingResult = page === 0 && !onlyIds
        ? await supabase.from("posts").select("*").neq("media_type", "story").eq("is_adult", false).gte("created_at", new Date(Date.now() - 3 * 86400000).toISOString()).order("likes_count", { ascending: false }).limit(10)
        : { data: [] as typeof data, error: null };
      // Hashtags you follow add their recent posts to For you, like Instagram.
      let tagRows: NonNullable<typeof data> = [];
      if (page === 0 && !onlyIds && currentUserId) {
        try {
          const { data: tagFollows } = await (supabase.from as unknown as (t: string) => any)("hashtag_follows").select("tag").eq("user_id", currentUserId).limit(10); // eslint-disable-line @typescript-eslint/no-explicit-any
          const tags = ((tagFollows ?? []) as { tag: string }[]).map(t => t.tag);
          if (tags.length) {
            const { data: tagged } = await supabase.from("posts").select("*").or(tags.map(t => `caption.ilike.%#${t}%`).join(",")).neq("media_type", "story").eq("is_adult", false).order("created_at", { ascending: false }).limit(FEED_PAGE_SIZE);
            tagRows = (tagged ?? []).filter(post => extractHashtags(post.caption ?? "").some(t => tags.includes(t)));
          }
        } catch { /* hashtag posts are a bonus; the feed still loads without them */ }
      }
      const blockedIds = await getBlockedIds();
      const uniquePostRows = [...new Map([...(data ?? []), ...(followedPostResult.data ?? []), ...(trendingResult.data ?? []), ...tagRows].map(post => [post.id, post])).values()];
      // Archived posts stay on the owner's account only (the database already hides them from everyone else).
      const postRows = await dropDeadMedia(uniquePostRows.filter(post => !blockedIds.has(post.user_id) && !muted.has(post.user_id) && !(post as { archived_at?: string | null }).archived_at), postMediaUrls);
      const rows = [
        ...postRows,
        ...(await dropDeadMedia((reelRows ?? []) as any[], (r: any) => [r.video_url])).map(r => ({ ...r, _reel: true, media_url: r.video_url, media_type: "video" })),
      ].filter(r => !blockedIds.has(r.user_id) && !muted.has(r.user_id)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      hasMoreRef.current = (data ?? []).length === FEED_PAGE_SIZE;
      setHasMore(hasMoreRef.current);
      pageRef.current = page + 1;
      if (rows.length) {
        // Newest first everywhere: a new post always lands at the top of the feed.
        const sorted = rows;
        const userIds = [...new Set(sorted.map(p => p.user_id))];
        const { data: profiles } = await supabase
          .from("profiles")
          .select("user_id, display_name, username, avatar_url, is_verified, is_official, badge, premium_tier, premium_until")
          .in("user_id", userIds);

        const profileMap = new Map(profiles?.map(p => [p.user_id, p]) || []);
        const nextPosts = sorted.map(post => ({ ...post, profile: profileMap.get(post.user_id) || null }));
        setPosts(current => {
          if (reset) return nextPosts;
          const known = new Set(current.map(post => post.id));
          // keep the whole feed newest first as older pages arrive
          return [...current, ...nextPosts.filter(post => !known.has(post.id))].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
        });
      } else if (reset) {
        setPosts([]);
      }
    } catch (error) {
      // Offline: keep showing whatever is already on screen and stay quiet instead of toasting on every refresh.
      if (navigator.onLine) toast.error(error instanceof Error ? error.message : "Couldn't load posts");
    } finally {
      loadingRef.current = false;
      setLoading(false);
      if (pendingRefreshRef.current) {
        pendingRefreshRef.current = false;
        void fetchPosts(true);
      }
    }
  }, [currentUserId, feedMode]);

  useEffect(() => {
    void fetchPosts(true);
    // Only refetch when posts are added or removed (not on every like), and coalesce bursts.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => { clearTimeout(timer); timer = setTimeout(() => void fetchPosts(true), 1500); };
    const channel = supabase.channel("home-posts")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "posts" }, refresh)
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "posts" }, refresh)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "reels" }, refresh)
      .subscribe();
    window.addEventListener("prime:posted", refresh);
    let lastReturnRefreshAt = Date.now();
    const refreshOnReturn = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastReturnRefreshAt < 1200) return;
      lastReturnRefreshAt = now;
      void fetchPosts(true);
    };
    window.addEventListener("pageshow", refreshOnReturn);
    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("prime:posted", refresh);
      window.removeEventListener("pageshow", refreshOnReturn);
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", refreshOnReturn);
      void supabase.removeChannel(channel);
    };
  }, [fetchPosts]);

  useEffect(() => {
    const end = endRef.current;
    if (!end || loading || !hasMore) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void fetchPosts();
    }, { rootMargin: "600px" });
    observer.observe(end);
    return () => observer.disconnect();
  }, [fetchPosts, hasMore, loading]);

  const mainRef = useRef<HTMLElement>(null);
  const { pull, refreshing, ready } = usePullToRefresh(mainRef, async () => {
    window.dispatchEvent(new Event("prime:stories-changed"));
    await fetchPosts(true);
  });

  return (
    <div className="relative min-h-screen overflow-hidden bg-[radial-gradient(ellipse_at_12%_8%,hsl(280_70%_45%_/_0.18),transparent_32%),radial-gradient(ellipse_at_92%_18%,hsl(190_80%_45%_/_0.14),transparent_30%),hsl(var(--background))]">
      <TopNavBar feedMode={feedMode} onFeedModeChange={setFeedMode} />

      <main ref={mainRef} className="relative z-10 pt-[4.5rem] pb-24">
        {(pull > 0 || refreshing) && (
          <div className="pointer-events-none absolute inset-x-0 top-[4.5rem] z-20 flex justify-center" style={{ transform: `translateY(${Math.max(0, pull - 36)}px)` }} aria-live="polite">
            <div className="liquid-glass-elevated flex h-9 w-9 items-center justify-center rounded-full">
              <RefreshCw className={`h-4 w-4 text-primary ${refreshing ? "animate-spin" : ""}`} style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)`, opacity: ready ? 1 : 0.6 }} />
              <span className="sr-only">{refreshing ? "Refreshing" : ready ? "Release to refresh" : "Pull to refresh"}</span>
            </div>
          </div>
        )}
        <div style={pull ? { transform: `translateY(${pull}px)`, transition: refreshing ? "transform .2s" : "none" } : { transition: "transform .25s" }}>
        <div className="mt-1 mb-2 border-b border-border/40 pb-2">
          <StoriesBar />
        </div>
        <UploadStrip />
        {feedMode !== "for_you" && (
          <div className="flex items-center justify-between px-4 pb-2 pt-1">
            <p className="text-sm font-semibold text-foreground">{feedMode === "following" ? "Following" : "Favorites"}</p>
            <button type="button" onClick={() => setFeedMode("for_you")} className="text-xs font-semibold text-primary">Back to For you</button>
          </div>
        )}
        <div className="px-4">
          {posts.length === 0 && loading ? (
            <FeedSkeleton />
          ) : posts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-16 h-16 rounded-3xl liquid-glass flex items-center justify-center mb-4">
                <span className="text-2xl relative z-10">📷</span>
              </div>
              <p className="text-foreground font-semibold mb-1">{feedMode === "favorites" ? "No favorites yet" : feedMode === "following" ? "Nothing from people you follow yet" : "Your feed is ready"}</p>
              <p className="text-sm text-muted-foreground">{feedMode === "favorites" ? "Add people to Favorites from a post's ⋯ menu or Settings › Favorites. Their posts show up here." : feedMode === "following" ? "Follow people to see their posts here, newest first." : "No posts yet. Create your first post to get started."}</p>
            </div>
          ) : (
            posts.map((post, i) => post._reel ? (
              <div key={`reel-${post.id}`}>
                {i === 3 && feedMode === "for_you" && <div className="-mx-4 mb-6"><SuggestedPeopleStrip /></div>}
                {i === 8 && feedMode === "for_you" && <div className="-mx-4 mb-6"><SuggestedReelsStrip /></div>}
                <HomeReelCard reel={post} timeAgo={timeAgo(post.created_at)} />
              </div>
            ) : (
              <div key={post.id}>
              {i === 3 && feedMode === "for_you" && <div className="-mx-4 mb-6"><SuggestedPeopleStrip /></div>}
              {i === 8 && feedMode === "for_you" && <div className="-mx-4 mb-6"><SuggestedReelsStrip /></div>}
              <FeedPost
                key={post.id}
                image={post.media_url || ""}
                poster={post.thumbnail_url}
                mediaType={post.media_type || "image"}
                username={post.profile?.username || post.profile?.display_name || "User"}
                avatar={post.profile?.avatar_url || (post.profile?.display_name || "U")[0].toUpperCase()}
                caption={post.caption || ""}
                likes={post.likes_count || 0}
                comments={0}
                timeAgo={timeAgo(post.created_at)}
                index={i}
                postId={post.id}
                authorId={post.user_id}
                badge={(post.profile as any)?.badge}
                premiumUntil={(post.profile as any)?.premium_until}
                premiumTier={(post.profile as any)?.premium_tier}
                isVerified={post.profile?.is_verified}
                isOfficial={post.profile?.is_official}
                views={post.views_count || 0}
                mediaItems={(post as any).media_items ?? null}
                allowComments={(post as any).allow_comments !== false}
                hideLikes={!!(post as any).hide_likes}
                location={(post as any).location ?? null}
                altText={(post as any).alt_text ?? null}
                music={post.music_title ? {
                  title: post.music_title,
                  artist: post.music_artist,
                  art_url: post.music_art_url,
                  stream_url: post.music_url,
                  youtube_id: post.music_youtube_id,
                  start: (post as any).music_start,
                  len: (post as any).music_len,
                  volume: (post as any).music_volume,
                } : null}
              />
              </div>
            ))
          )}
          {posts.length > 0 && (
            <div ref={endRef} className="flex min-h-12 items-center justify-center py-4">
              {loading ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : !hasMore && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-5 w-5 text-primary" />You're all caught up</p>
              )}
            </div>
          )}
        </div>
        </div>
      </main>

      <PostDeepLink />
      <FloatingActions />
      <GlassTabBar />
    </div>
  );
};

export default Index;
