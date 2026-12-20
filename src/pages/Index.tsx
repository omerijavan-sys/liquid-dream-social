import HomeReelCard from "@/components/HomeReelCard";
import { dropDeadMedia, postMediaUrls } from "@/lib/oldMedia";
import { useState, useEffect, useRef, useCallback, Fragment } from "react";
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
import MemoriesCard from "@/features/memories/MemoriesCard";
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

/** Where paid post boosts sit in For you: before the 2nd, 6th and 11th post. */
const BOOST_SLOTS = [1, 5, 10];
const FEED_PROFILE_COLUMNS = "user_id, display_name, username, avatar_url, is_verified, is_official, badge, premium_tier, premium_until";

/**
 * Posts their owners paid to boost, ready for the For you feed (best boost first). The server picks boosts that are still
 * running and that this person hasn't seen yet; the posts then load through the normal privacy rules.
 */
const fetchBoostedPosts = async (skipAuthor: (userId: string) => boolean): Promise<any[]> => { // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    const { data: picks } = await (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: { post_id: string; tier: string }[] | null }>)("active_boosts", { _placement: "feed", _limit: BOOST_SLOTS.length });
    if (!picks?.length) return [];
    const tierOf = new Map(picks.map((b) => [b.post_id, b.tier]));
    const { data: rows } = await supabase.from("posts").select("*").in("id", [...tierOf.keys()]);
    const usable = (rows ?? []).filter((r) => !skipAuthor(r.user_id) && !(r as { group_id?: string | null }).group_id);
    const live = await dropDeadMedia(usable, postMediaUrls);
    if (!live.length) return [];
    const { data: profiles } = await supabase.from("profiles").select(FEED_PROFILE_COLUMNS).in("user_id", [...new Set(live.map((r) => r.user_id))]);
    const profileMap = new Map((profiles ?? []).map((p) => [p.user_id, p]));
    const byId = new Map(live.map((r) => [r.id, r]));
    return picks.map((b) => byId.get(b.post_id)).filter(Boolean).map((r) => ({ ...r!, profile: profileMap.get(r!.user_id) || null, group: null, _boost: tierOf.get(r!.id) }));
  } catch { return []; /* boosts are extra: the feed loads without them */ }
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

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const feedCacheKey = (uid: string | undefined, mode: string) => `primegram:feed-cache:${uid ?? "guest"}:${mode}`;

/** FeedPost props for a feed row (normal posts and boosted ones). */
const feedPostProps = (post: any, i: number): React.ComponentProps<typeof FeedPost> => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
  image: post.media_url || "",
  poster: post.thumbnail_url,
  mediaType: post.media_type || "image",
  group: post.group ?? null,
  username: post.profile?.username || post.profile?.display_name || "User",
  avatar: post.profile?.avatar_url || (post.profile?.display_name || "U")[0].toUpperCase(),
  caption: post.caption || "",
  likes: post.likes_count || 0,
  comments: 0,
  timeAgo: timeAgo(post.created_at),
  index: i,
  postId: post.id,
  authorId: post.user_id,
  badge: post.profile?.badge,
  premiumUntil: post.profile?.premium_until,
  premiumTier: post.profile?.premium_tier,
  isVerified: post.profile?.is_verified,
  isOfficial: post.profile?.is_official,
  views: post.views_count || 0,
  mediaItems: post.media_items ?? null,
  allowComments: post.allow_comments !== false,
  allowDownload: post.allow_download !== false,
  hideLikes: !!post.hide_likes,
  location: post.location ?? null,
  altText: post.alt_text ?? null,
  boosted: post._boost ?? null,
  music: post.music_title ? {
    title: post.music_title,
    artist: post.music_artist,
    art_url: post.music_art_url,
    stream_url: post.music_url,
    youtube_id: post.music_youtube_id,
    start: post.music_start,
    len: post.music_len,
    volume: post.music_volume,
  } : null,
});

const Index = () => {
  const [feedMode, setFeedModeState] = useState<FeedMode>(() => {
    const saved = localStorage.getItem(MODE_KEY);
    return saved === "following" || saved === "favorites" ? saved : "for_you";
  });
  const setFeedMode = (m: FeedMode) => { localStorage.setItem(MODE_KEY, m); setFeedModeState(m); window.scrollTo({ top: 0 }); };
  const [posts, setPosts] = useState<any[]>([]);
  const [boosted, setBoosted] = useState<any[]>([]); // eslint-disable-line @typescript-eslint/no-explicit-any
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
      const first = page === 0;
      const db = supabase.from.bind(supabase) as unknown as (t: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
      // Everything that doesn't depend on who you follow starts at once (it used to run one request after another).
      const hashtagRowsPromise = (async (): Promise<Row[]> => {
        if (!first || feedMode !== "for_you" || !currentUserId) return [];
        try {
          const { data: tagFollows } = await db("hashtag_follows").select("tag").eq("user_id", currentUserId).limit(10);
          const tags = ((tagFollows ?? []) as { tag: string }[]).map(t => t.tag);
          if (!tags.length) return [];
          const { data: tagged } = await supabase.from("posts").select("*").or(tags.map(t => `caption.ilike.%#${t}%`).join(",")).neq("media_type", "story").eq("is_adult", false).order("created_at", { ascending: false }).limit(FEED_PAGE_SIZE);
          return (tagged ?? []).filter(post => extractHashtags(post.caption ?? "").some(t => tags.includes(t)));
        } catch { return []; /* hashtag posts are a bonus; the feed still loads without them */ }
      })();
      const pageRange = (q: any) => q.order("created_at", { ascending: false }).range(page * FEED_PAGE_SIZE, page * FEED_PAGE_SIZE + FEED_PAGE_SIZE - 1); // eslint-disable-line @typescript-eslint/no-explicit-any
      const postsBase = () => supabase.from("posts").select("*").neq("media_type", "story").eq("is_adult", false);
      const [{ data: follows, error: followsError }, { data: reelRows }, muted, favorites, blockedIds, trendingResult, forYouResult] = await Promise.all([
        currentUserId
          ? supabase.from("follows").select("following_id").eq("follower_id", currentUserId)
          : Promise.resolve({ data: [], error: null }),
        first && feedMode === "for_you"
          ? supabase.from("reels").select("*").is("source_post_id", null).order("created_at", { ascending: false }).limit(15)
          : Promise.resolve({ data: [] as Row[] }),
        currentUserId ? getMutedPostIds(currentUserId) : Promise.resolve(new Set<string>()),
        currentUserId && feedMode === "favorites" ? listIds(currentUserId, "user_favorites").catch(() => new Set<string>()) : Promise.resolve(new Set<string>()),
        getBlockedIds(),
        // Trending people: the most-liked posts of the last few days join For you (still placed by when they were posted).
        first && feedMode === "for_you"
          ? postsBase().gte("created_at", new Date(Date.now() - 3 * 86400000).toISOString()).order("likes_count", { ascending: false }).limit(10)
          : Promise.resolve({ data: [] as Row[], error: null }),
        // For you needs nobody's list, so its page loads alongside everything else.
        feedMode === "for_you" ? pageRange(postsBase()) : Promise.resolve(null),
      ]);
      if (followsError) throw followsError;
      // Paid post boosts get fixed spots in For you (loaded alongside, never holding up the feed).
      if (first && feedMode === "for_you") void fetchBoostedPosts((id) => blockedIds.has(id) || muted.has(id)).then(setBoosted);
      else if (first) setBoosted([]);
      const followedIds = [...new Set((follows ?? []).map(follow => follow.following_id))];
      // For you: newest first, mixing everyone, people you follow and what's trending. Following / Favorites: only those people, newest first.
      const onlyIds = feedMode === "following" ? [...followedIds, ...(currentUserId ? [currentUserId] : [])] : feedMode === "favorites" ? [...favorites] : null;
      const [mainResult, followedPostResult, tagRows] = await Promise.all([
        forYouResult ?? pageRange(postsBase().in("user_id", onlyIds?.length ? onlyIds : ["00000000-0000-0000-0000-000000000000"])),
        first && !onlyIds && followedIds.length
          ? postsBase().in("user_id", followedIds).order("created_at", { ascending: false }).limit(FEED_PAGE_SIZE)
          : Promise.resolve({ data: [] as Row[], error: null }),
        hashtagRowsPromise,
      ]);
      const { data, error } = mainResult as { data: any[] | null; error: Error | null }; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (error) throw error;
      if (followedPostResult.error) throw followedPostResult.error;
      const uniquePostRows = [...new Map([...(data ?? []), ...(followedPostResult.data ?? []), ...(trendingResult.data ?? []), ...tagRows].map(post => [post.id, post])).values()];
      // Archived posts stay on the owner's account only (the database already hides them from everyone else).
      const [postRows, liveReels] = await Promise.all([
        dropDeadMedia(uniquePostRows.filter(post => !blockedIds.has(post.user_id) && !muted.has(post.user_id) && !(post as { archived_at?: string | null }).archived_at), postMediaUrls),
        dropDeadMedia((reelRows ?? []) as Row[], (r: Row) => [r.video_url as string | null]),
      ]);
      const rows = [
        ...postRows,
        ...liveReels.map(r => ({ ...r, _reel: true, media_url: r.video_url, media_type: "video" })),
      ].filter(r => !blockedIds.has(r.user_id) && !muted.has(r.user_id)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      hasMoreRef.current = (data ?? []).length === FEED_PAGE_SIZE;
      setHasMore(hasMoreRef.current);
      pageRef.current = page + 1;
      if (rows.length) {
        // Newest first everywhere: a new post always lands at the top of the feed.
        const sorted = rows;
        const userIds = [...new Set(sorted.map(p => p.user_id))];
        const groupIds = [...new Set(sorted.map(p => (p as Row).group_id as string | null).filter((g): g is string => !!g))];
        const [{ data: profiles }, groupCards] = await Promise.all([
          supabase
            .from("profiles")
            .select(FEED_PROFILE_COLUMNS)
            .in("user_id", userIds),
          // Posts made as a group show the group's name and picture.
          groupIds.length
            ? (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: Row[] | null }>)("feed_group_cards", { _ids: groupIds }).then(r => r.data ?? []).catch(() => [] as Row[])
            : Promise.resolve([] as Row[]),
        ]);
        const groupMap = new Map(groupCards.map(g => [g.id as string, g]));

        const profileMap = new Map(profiles?.map(p => [p.user_id, p]) || []);
        const nextPosts = sorted.map(post => ({ ...post, profile: profileMap.get(post.user_id) || null, group: groupMap.get((post as Row).group_id) || null }));
        // Remember the top of the feed so the next app open shows it instantly while fresh posts load.
        if (first) { try { localStorage.setItem(feedCacheKey(currentUserId, feedMode), JSON.stringify(nextPosts.slice(0, 12))); } catch { /* storage full: skip */ } }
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

  // Show the last feed straight away (from this device) while the network catches up.
  useEffect(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(feedCacheKey(currentUserId, feedMode)) || "null");
      if (Array.isArray(cached) && cached.length) setPosts(current => (current.length ? current : cached));
    } catch { /* bad cache: ignore */ }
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

  // Paid boosts sit in fixed spots in For you; the same post isn't shown twice.
  const boostsOn = feedMode === "for_you" && boosted.length > 0;
  const boostedIds = new Set(boosted.map((b) => b.id));
  const shownPosts = boostsOn ? posts.filter((p) => p._reel || !boostedIds.has(p.id)) : posts;
  const boostSlot = (i: number) => {
    const k = boostsOn ? BOOST_SLOTS.indexOf(i) : -1;
    const b = k >= 0 ? boosted[k] : null;
    return b ? <FeedPost key={`boost-${b.id}`} {...feedPostProps(b, i)} /> : null;
  };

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
        <MemoriesCard />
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
            shownPosts.map((post, i) => <Fragment key={`${post._reel ? "reel-" : ""}${post.id}`}>{boostSlot(i)}{post._reel ? (
              <div>
                {i === 3 && feedMode === "for_you" && <div className="-mx-4 mb-6"><SuggestedPeopleStrip /></div>}
                {i === 8 && feedMode === "for_you" && <div className="-mx-4 mb-6"><SuggestedReelsStrip /></div>}
                <HomeReelCard reel={post} timeAgo={timeAgo(post.created_at)} />
              </div>
            ) : (
              <div>
              {i === 3 && feedMode === "for_you" && <div className="-mx-4 mb-6"><SuggestedPeopleStrip /></div>}
              {i === 8 && feedMode === "for_you" && <div className="-mx-4 mb-6"><SuggestedReelsStrip /></div>}
              <FeedPost key={post.id} {...feedPostProps(post, i)} />
              </div>
            )}</Fragment>)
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
