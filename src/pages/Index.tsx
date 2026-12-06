import HomeReelCard from "@/components/HomeReelCard";
import { dropDeadMedia, postMediaUrls } from "@/lib/oldMedia";
import { useState, useEffect, useRef, useCallback } from "react";
import TopNavBar from "@/components/TopNavBar";
import GlassTabBar from "@/components/GlassTabBar";
import AuroraHud from "@/components/AuroraHud";
import DailyDrops from "@/features/drops/DailyDrops";
import ChallengeBanner from "@/features/challenges/ChallengeBanner";
import { FeedSkeleton } from "@/components/PostSkeleton";
import WrappedBanner from "@/features/vibe/WrappedBanner";
import { getBlockedIds } from "@/utils/blocks";
import TrendingStrip from "@/components/TrendingStrip";
import SuggestedPeopleStrip from "@/components/SuggestedPeopleStrip";
import { useCoverBackfill } from "@/hooks/useCoverBackfill";
import StoriesBar from "@/components/StoriesBar";
import FloatingActions from "@/components/FloatingActions";
import UploadStrip from "@/components/UploadStrip";
import FeedPost from "@/components/FeedPost";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { timeAgo } from "@/utils/timeAgo";
import { Film, Heart, Loader2, MessageCircle, Play, Plus, RefreshCw, WalletCards } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

const FEED_PAGE_SIZE = 20;

const Index = () => {
  const navigate = useNavigate();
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
      const reelsPromise = page === 0
        ? supabase.from("reels").select("*").is("source_post_id", null).order("created_at", { ascending: false }).limit(15)
        : Promise.resolve({ data: [] as any[] });
      const [{ data, error }, { data: follows, error: followsError }, { data: reelRows }] = await Promise.all([
        supabase
          .from("posts")
          .select("*")
          .neq("media_type", "story")
          .eq("is_adult", false)
          .order("created_at", { ascending: false })
          .range(page * FEED_PAGE_SIZE, page * FEED_PAGE_SIZE + FEED_PAGE_SIZE - 1),
        currentUserId
          ? supabase.from("follows").select("following_id").eq("follower_id", currentUserId)
          : Promise.resolve({ data: [], error: null }),
        reelsPromise,
      ]);

      if (error) throw error;
      if (followsError) throw followsError;
      const followedIds = [...new Set((follows ?? []).map(follow => follow.following_id))];
      const followedPostResult = page === 0 && followedIds.length
        ? await supabase.from("posts").select("*").in("user_id", followedIds).neq("media_type", "story").eq("is_adult", false).order("created_at", { ascending: false }).limit(FEED_PAGE_SIZE)
        : { data: [] as typeof data, error: null };
      if (followedPostResult.error) throw followedPostResult.error;
      const blockedIds = await getBlockedIds();
      const uniquePostRows = [...new Map([...(data ?? []), ...(followedPostResult.data ?? [])].map(post => [post.id, post])).values()];
      const postRows = await dropDeadMedia(uniquePostRows.filter(post => !blockedIds.has(post.user_id)), postMediaUrls);
      const rows = [
        ...postRows,
        ...(await dropDeadMedia((reelRows ?? []) as any[], (r: any) => [r.video_url])).map(r => ({ ...r, _reel: true, media_url: r.video_url, media_type: "video" })),
      ].filter(r => !blockedIds.has(r.user_id)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      hasMoreRef.current = postRows.length === FEED_PAGE_SIZE;
      setHasMore(hasMoreRef.current);
      pageRef.current = page + 1;
      if (rows.length) {
        const followed = new Set((follows || []).map(f => f.following_id));
        const sorted = [...rows].sort((a, b) => {
          const followedDifference = Number(!followed.has(a.user_id)) - Number(!followed.has(b.user_id));
          return followedDifference || Date.parse(b.created_at) - Date.parse(a.created_at);
        });
        const userIds = [...new Set(sorted.map(p => p.user_id))];
        const { data: profiles } = await supabase
          .from("profiles")
          .select("user_id, display_name, username, avatar_url, is_verified, is_official, badge")
          .in("user_id", userIds);

        const profileMap = new Map(profiles?.map(p => [p.user_id, p]) || []);
        const nextPosts = sorted.map(post => ({ ...post, profile: profileMap.get(post.user_id) || null }));
        setPosts(current => {
          if (reset) return nextPosts;
          const known = new Set(current.map(post => post.id));
          return [...current, ...nextPosts.filter(post => !known.has(post.id))];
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
  }, [currentUserId]);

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

  return (
    <div className="relative min-h-screen overflow-hidden bg-[radial-gradient(ellipse_at_12%_8%,hsl(280_70%_45%_/_0.18),transparent_32%),radial-gradient(ellipse_at_92%_18%,hsl(190_80%_45%_/_0.14),transparent_30%),hsl(var(--background))]">
      <TopNavBar />

      <main className="relative z-10 pt-14 pb-24">
        <div className="mt-2 mb-4">
          <StoriesBar />
        </div>
        <AuroraHud />
        <DailyDrops />
        <ChallengeBanner />
        <WrappedBanner />
        <SuggestedPeopleStrip />
        <TrendingStrip />
        <div className="mb-5 px-4">
          <div className="liquid-glass-elevated rounded-[2rem] p-4">
            <div className="relative z-10 mb-3 flex items-center justify-between">
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-primary/70">Primegram now</p>
                <p className="mt-1 text-sm font-semibold text-foreground">Your world, in one liquid space</p>
              </div>
              <button type="button" onClick={() => void fetchPosts(true)} aria-label="Refresh feed" title="Refresh feed" className="depth-press rounded-full p-2 text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                <RefreshCw className={`h-5 w-5 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>
            <div className="-mx-1 mb-2"><UploadStrip /></div>
            <div className="relative z-10 grid grid-cols-4 gap-2">
              {[
                { label: "Create", icon: Plus, path: "/create", color: "text-amber-300 bg-amber-300/15" },
                { label: "Messages", icon: MessageCircle, path: "/messages", color: "text-cyan-300 bg-cyan-300/15" },
                { label: "Wallet", icon: WalletCards, path: "/wallet", color: "text-emerald-300 bg-emerald-300/15" },
                { label: "Reels", icon: Film, path: "/reels", color: "text-fuchsia-300 bg-fuchsia-300/15" },
              ].map(({ label, icon: Icon, path, color }) => (
                <button key={label} onClick={() => (path === "/create" ? window.dispatchEvent(new CustomEvent("prime:create-menu")) : navigate(path))} className="depth-press flex flex-col items-center gap-1.5 rounded-2xl lg p-2.5 text-[10px] text-muted-foreground">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${color}`}><Icon className="h-4 w-4" /></span>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="px-4">
          {posts.length === 0 && loading ? (
            <FeedSkeleton />
          ) : posts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-16 h-16 rounded-3xl liquid-glass flex items-center justify-center mb-4">
                <span className="text-2xl relative z-10">📷</span>
              </div>
              <p className="text-foreground font-semibold mb-1">Your feed is ready</p>
              <p className="text-sm text-muted-foreground">No posts yet. Create your first post to get started.</p>
            </div>
          ) : (
            posts.map((post, i) => post._reel ? (
              <HomeReelCard key={`reel-${post.id}`} reel={post} timeAgo={timeAgo(post.created_at)} />
            ) : (
              <FeedPost
                key={post.id}
                image={post.media_url || ""}
                poster={post.thumbnail_url}
                mediaType={post.media_type || "image"}
                username={post.profile?.display_name || "User"}
                avatar={post.profile?.avatar_url || (post.profile?.display_name || "U")[0].toUpperCase()}
                caption={post.caption || ""}
                likes={post.likes_count || 0}
                comments={0}
                timeAgo={timeAgo(post.created_at)}
                index={i}
                postId={post.id}
                authorId={post.user_id}
                badge={(post.profile as any)?.badge}
                isVerified={post.profile?.is_verified}
                isOfficial={post.profile?.is_official}
                views={post.views_count || 0}
                mediaItems={(post as any).media_items ?? null}
                allowComments={(post as any).allow_comments !== false}
                hideLikes={!!(post as any).hide_likes}
                location={(post as any).location ?? null}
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
            ))
          )}
          {posts.length > 0 && (
            <div ref={endRef} className="flex min-h-12 items-center justify-center py-4">
              {loading && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
            </div>
          )}
        </div>
      </main>

      <FloatingActions />
      <GlassTabBar />
    </div>
  );
};

export default Index;
