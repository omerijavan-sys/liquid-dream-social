import { isPlayBuild } from "@/utils/playStore";
import AdminUserSheet from "@/features/admin/AdminUserSheet";
import { orderProfilePosts } from "@/features/profile/gridOrder";
import { ProfileLinksView, asLinks } from "@/components/ProfileLinks";
import PullToRefresh from "@/components/PullToRefresh";
import { useRoles } from "@/hooks/useRole";
import ShopTab from "@/features/shop/ShopTab";
import { collabPostsOf, withCollabPosts } from "@/features/shop/shop";
import PublicVibe from "@/features/vibe/PublicVibe";
import { dropDeadMedia, postMediaUrls } from "@/lib/oldMedia";
import StreakBadge from "@/features/drops/StreakBadge";
import { useEffect, useRef, useState } from "react";
import VideoThumb from "@/components/VideoThumb";
import ProfileAvatarPreview from "@/components/ProfileAvatarPreview";
import ProfileReelsViewer from "@/components/ProfileReelsViewer";
import ProfilePostsViewer from "@/components/ProfilePostsViewer";
import { useNavigate, useParams } from "react-router-dom";
import ListeningNow from "@/components/ListeningNow";
import { motion } from "framer-motion";
import { ArrowLeft, Film, Sparkles, BarChart3, BadgeDollarSign, Eye, Grid3X3, Loader2, Lock, Pin, UserSquare2, X, ShoppingBag, Shield } from "lucide-react";
import ProfileActionsMenu from "@/components/ProfileActionsMenu";
import RichText from "@/components/RichText";
import ProfileCover from "@/components/ProfileCover";
import { VIDEO_COVER_LEVEL } from "@/features/profile/videoCover";
import FollowListDialog, { FollowButton } from "@/components/FollowListDialog";
import SuggestedPeople from "@/components/SuggestedPeople";
import StoryHighlights from "@/features/stories/StoryHighlights";
import { getFollowState } from "@/lib/follow";
import CommentsSection from "@/components/CommentsSection";
import { AuraDialog, AuraSection, AnalyticsDialog, auraGlowStyle, useAuraRank } from "@/components/ProfileDashboards";
import AuraStat from "@/components/AuraStat";
import PostMusicPlayer from "@/components/PostMusicPlayer";
import GlassTabBar from "@/components/GlassTabBar";
import VerifiedBadge from "@/components/VerifiedBadge";
import VerificationBadges from "@/components/VerificationBadges";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { subscriberContentCount } from "@/features/creator/subscriberContent";
import TipAndSubscribeModal from "@/components/TipAndSubscribeModal";
import { tipWithPrimePay, subscribeWithPrimePay } from "@/lib/primePay";
import { ContactButtons, PremiumRing, ProfileSongPill, accentOf, type PerkFields } from "@/components/ProfilePerks";
import { levelOfProfile } from "@/lib/premium";

type Profile = {
  user_id: string;
  username: string | null;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  cover_url?: string | null;
  cover_video_url?: string | null;
  cover_video_poster?: string | null;
  is_verified: boolean | null;
  email_verified?: boolean | null;
  phone_verified?: boolean | null;
  is_official: boolean | null;
  badge?: string | null;
  premium_tier?: string | null;
  premium_until?: string | null;
} & PerkFields;

type ProfilePost = {
  id: string;
  user_id: string;
  caption: string | null;
  media_url: string | null;
  media_type: string | null;
  created_at: string;
  likes_count: number;
  views_count: number;
  music_title: string | null;
  music_artist: string | null;
  music_art_url: string | null;
  music_url: string | null;
  music_youtube_id: string | null;
};

const PublicProfilePage = () => {
  const { userId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [auraOpen, setAuraOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const aura = useAuraRank(userId);
  const glow = auraGlowStyle(aura?.aura ?? 0);
  const perkLevel = levelOfProfile(profile);
  // Posts and reels reload when you follow or unfollow, since a private account's content depends on it.
  const [contentKey, setContentKey] = useState(0);
  const [reelTotal, setReelTotal] = useState(0);
  const [postTotal, setPostTotal] = useState<number | null>(null);
  useEffect(() => { if (!userId) return; void supabase.from("posts").select("id", { count: "exact", head: true }).eq("user_id", userId).neq("media_type", "story").then(({ count }) => setPostTotal(count)); }, [userId, contentKey]);
  const { isModerator } = useRoles();
  const [adminOpen, setAdminOpen] = useState(false);
  const [ptab, setPtab] = useState<"posts" | "reels" | "tagged" | "shop" | "aura">("posts");
  const [followsYou, setFollowsYou] = useState(false);
  const [tagged, setTagged] = useState<ProfilePost[]>([]);
  useEffect(() => {
    if (!userId || ptab !== "tagged") return;
    void (async () => {
      const { data } = await supabase.from("post_tags").select("post_id").eq("user_id", userId).eq("approved", true).order("created_at", { ascending: false }).limit(120);
      const ids = (data ?? []).map((t) => t.post_id);
      const { data: p } = ids.length ? await supabase.from("posts").select("*").in("id", ids) : { data: [] };
      setTagged(((p ?? []) as ProfilePost[]).filter((x) => !(x as { archived_at?: string | null }).archived_at));
    })();
  }, [userId, ptab, contentKey]);
  const [reels, setReels] = useState<{ id: string; video_url: string; caption: string | null; thumbnail_url: string | null; views_count: number | null; likes_count: number | null }[]>([]);
  useEffect(() => {
    if (!userId) return;
    void supabase.from("reels").select("id, video_url, caption, thumbnail_url, views_count, likes_count").eq("user_id", userId).order("created_at", { ascending: false }).then(async ({ data }) => setReels((await dropDeadMedia((data ?? []) as { video_url: string | null }[], r => [r.video_url])) as never));
  }, [userId, contentKey]);
  const reelViews = reels.reduce((n, r) => n + (r.views_count ?? 0), 0);
  const reelLikes = reels.reduce((n, r) => n + (r.likes_count ?? 0), 0);
  useEffect(() => { if (!userId) return; void supabase.from("reels").select("id", { count: "exact", head: true }).eq("user_id", userId).is("source_post_id", null).then(({ count }) => setReelTotal(count ?? 0)); }, [userId, contentKey]);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [posts, setPosts] = useState<ProfilePost[]>([]);
  const [followers, setFollowers] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  // Tap Followers / Following to see the lists, like Instagram (closed when you open someone else).
  const [listMode, setListMode] = useState<"followers" | "following" | null>(null);
  const [myFollowing, setMyFollowing] = useState<Set<string>>(() => new Set());
  useEffect(() => { setListMode(null); }, [userId]);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void supabase.from("follows").select("following_id").eq("follower_id", user.id).then(({ data }) => {
      if (!cancelled) setMyFollowing(new Set((data ?? []).map((r) => r.following_id)));
    });
    return () => { cancelled = true; };
  }, [user, userId]);
  const [following, setFollowing] = useState(false);
  const [requested, setRequested] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedPost, setSelectedPost] = useState<ProfilePost | null>(null);
  const [selectedReelId, setSelectedReelId] = useState<string | null>(null);
  const [creatorPrice, setCreatorPrice] = useState<number | null>(null);
  const [subscribedUntil, setSubscribedUntil] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const loadSubscription = async () => {
      const [creator, subscription] = await Promise.all([
        supabase.from("creator_profiles").select("monthly_price").eq("user_id", userId).maybeSingle(),
        user && user.id !== userId
          ? supabase.from("subscriptions").select("status, expires_at").eq("subscriber_id", user.id).eq("creator_id", userId).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (cancelled) return;
      if (creator.error || subscription.error) {
        toast.error("Couldn't load creator subscription details");
        return;
      }
      setCreatorPrice(creator.data?.monthly_price ?? null);
      setSubscribedUntil(
        subscription.data?.status === "active" && new Date(subscription.data.expires_at) > new Date()
          ? subscription.data.expires_at
          : null,
      );
    };
    void loadSubscription();
    return () => { cancelled = true; };
  }, [user, userId]);

  const [subModalOpen, setSubModalOpen] = useState(false);
  const [lockedCount, setLockedCount] = useState(0);
  useEffect(() => {
    if (!userId || !user || user.id === userId) { setLockedCount(0); return; }
    let cancelled = false;
    void subscriberContentCount(userId).then(n => { if (!cancelled) setLockedCount(n); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [user, userId]);

  const quietReload = useRef(false);
  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    // Pull to refresh reloads quietly, keeping the profile on screen.
    if (!quietReload.current) setLoading(true);
    quietReload.current = false;
    const load = async () => {
      const [profileRes, postsRes, followersRes, followingRes, followState, privateRes, followsYouRes] = await Promise.all([
        supabase
          .from("profiles")
          .select("user_id,username,display_name,bio,avatar_url,cover_url,cover_video_url,cover_video_poster,is_verified,is_official,badge,premium_tier,premium_until,email_verified,phone_verified,profile_accent,profile_ring,profile_song,contact_email,contact_phone,links" as "user_id")
          .eq("user_id", userId)
          .maybeSingle(),
        supabase
          .from("posts")
          .select("*")
          .eq("user_id", userId)
          .neq("media_type", "story")
          .order("created_at", { ascending: false })
          .limit(60),
        supabase.from("follows").select("id", { count: "exact", head: true }).eq("following_id", userId),
        supabase.from("follows").select("id", { count: "exact", head: true }).eq("follower_id", userId),
        user && user.id !== userId ? getFollowState(user.id, userId) : Promise.resolve("none" as const),
        user ? supabase.rpc("is_private_account", { p_user: userId }) : Promise.resolve({ data: false, error: null }),
        user && user.id !== userId ? supabase.from("follows").select("id").eq("follower_id", userId).eq("following_id", user.id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      if (cancelled) return;
      if (profileRes.error || postsRes.error || followersRes.error || followingRes.error) {
        toast.error("Couldn't load this profile");
      }
      setProfile(profileRes.data as unknown as Profile | null);
      // Counts toward the owner's profile-visit insight (they only ever see the total).
      if (user && user.id !== userId && profileRes.data) {
        void (supabase.from("profile_visits" as never) as any).upsert({ profile_id: userId, viewer_id: user.id }, { onConflict: "profile_id,viewer_id,day", ignoreDuplicates: true }).then(() => undefined, () => undefined);
      }
      // Archived posts are the owner's only; up to 3 pinned posts come first.
      const visible = orderProfilePosts((postsRes.data ?? []).filter((p: { archived_at?: string | null }) => !p.archived_at));
      setPosts(await dropDeadMedia(withCollabPosts(visible, await collabPostsOf(userId).catch(() => []) as typeof visible), postMediaUrls));
      setFollowsYou(!!followsYouRes.data);
      setFollowers(followersRes.count ?? 0);
      setFollowingCount(followingRes.count ?? 0);
      setFollowing(followState === "following");
      setRequested(followState === "requested");
      setIsPrivate(!!privateRes.data);
      setLoading(false);
    };
    // Whatever fails, never leave the profile spinning forever.
    load().catch((e) => {
      console.error("profile load", e);
      if (!cancelled) { toast.error("Couldn't load this profile"); setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [user, userId, contentKey]);
  // A private account's posts, reels and highlights are only for the people it approved.
  const locked = isPrivate && !following && user?.id !== userId;

  return (
    <div className="min-h-screen bg-background pb-28">
      {adminOpen && userId && <AdminUserSheet userId={userId} onClose={() => { setAdminOpen(false); setContentKey((k) => k + 1); }} />}
      <header className="liquid-glass-elevated safe-area-top sticky top-0 z-20">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-5 py-4">
          <button onClick={() => navigate(-1)} aria-label="Go back" className="depth-press">
            <ArrowLeft className="h-5 w-5 text-foreground" />
          </button>
          <h1 className="flex items-center gap-1 text-headline text-foreground">
            {profile?.username ? `@${profile.username}` : "Profile"}
            <VerifiedBadge isVerified={profile?.is_verified} isOfficial={profile?.is_official} badge={profile?.badge} premiumUntil={(profile as { premium_until?: string | null } | null)?.premium_until} premiumTier={(profile as { premium_tier?: string | null } | null)?.premium_tier} />
          </h1>
          {userId && (
            <div className="ml-auto flex items-center gap-3">
              {isModerator && user?.id !== userId && (
                <button onClick={() => setAdminOpen(true)} aria-label="Admin tools" title="Admin tools" className="depth-press flex h-8 w-8 items-center justify-center rounded-full bg-red-500/15 text-red-400">
                  <Shield className="h-4 w-4" />
                </button>
              )}
              {creatorPrice !== null && user?.id !== userId && (
                <button onClick={() => document.getElementById("creator-sub-btn")?.scrollIntoView({ behavior: "smooth", block: "center" })} aria-label={`Subscribe · ${creatorPrice} KES per month`} className="depth-press flex items-center gap-1 rounded-full bg-primary/15 px-2 py-1 text-xs font-semibold text-primary">
                  <BadgeDollarSign className="h-4 w-4" />{creatorPrice.toLocaleString()}
                </button>
              )}
              <button onClick={() => setAuraOpen(true)} aria-label="Aura dashboard" className="depth-press"><Sparkles className="h-5 w-5 text-primary" /></button>
              <button onClick={() => setAnalyticsOpen(true)} aria-label="Analytics dashboard" className="depth-press"><BarChart3 className="h-5 w-5 text-primary" /></button>
            </div>
          )}
        </div>
      </header>
      <PullToRefresh onRefresh={() => { quietReload.current = true; setContentKey((k) => k + 1); return new Promise((r) => setTimeout(r, 700)); }}>

      <ProfileAvatarPreview open={avatarOpen} onOpenChange={setAvatarOpen} src={profile?.avatar_url} name={profile?.display_name || profile?.username} glowStyle={glow} />
      {userId && <AuraDialog userId={userId} open={auraOpen} onOpenChange={setAuraOpen} />}
      {userId && <AnalyticsDialog userId={userId} isOwner={user?.id === userId} open={analyticsOpen} onOpenChange={setAnalyticsOpen} />}
      <main className="mx-auto max-w-3xl">
        {loading ? (
          <div className="flex justify-center py-16 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : !profile ? (
          <p className="py-16 text-center text-sm text-muted-foreground">This profile is unavailable.</p>
        ) : (
          <>
            <section className="relative p-5" style={profile.cover_url || (perkLevel >= VIDEO_COVER_LEVEL && profile.cover_video_url) ? { paddingTop: 130 } : undefined}>
              <ProfileCover url={profile.cover_url} videoUrl={perkLevel >= VIDEO_COVER_LEVEL ? profile.cover_video_url : null} posterUrl={profile.cover_video_poster} />
              <div className="relative z-10 flex items-center gap-5">
                <button type="button" onClick={() => setAvatarOpen(true)} aria-label="View profile picture" className="depth-press shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
<PremiumRing ring={profile.profile_ring} level={perkLevel}>
                  <div style={glow} className={`h-20 w-20 overflow-hidden rounded-full bg-gradient-to-br from-primary to-accent p-0.5 ${Object.keys(glow).length ? "aura-glow" : ""}`}>
                    <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-background text-2xl font-bold text-primary">
                      {profile.avatar_url ? <img src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : (profile.display_name || profile.username || "U")[0].toUpperCase()}
                    </div>
                  </div>
                  </PremiumRing>
                </button>
                <div className="grid flex-1 grid-cols-4 items-start text-center">
                  <div><p className="text-lg font-bold text-foreground">{(postTotal ?? posts.length) + reelTotal}</p><p className="text-caption text-muted-foreground">Posts</p></div>
                  <button type="button" onClick={() => (locked ? toast("This account is private") : setListMode("followers"))} className="depth-press" aria-label={`${followers} followers. See who follows ${profile.username || "them"}`}><p className="text-lg font-bold text-foreground">{followers.toLocaleString()}</p><p className="text-caption text-muted-foreground">Followers</p></button>
                  <button type="button" onClick={() => (locked ? toast("This account is private") : setListMode("following"))} className="depth-press" aria-label={`Following ${followingCount}. See who ${profile.username || "they"} follows`}><p className="text-lg font-bold text-foreground">{followingCount.toLocaleString()}</p><p className="text-caption text-muted-foreground">Following</p></button>
                  <AuraStat tone="theme" aura={aura?.aura ?? null} onClick={() => setAuraOpen(true)} />
                </div>
              </div>
              <div className="relative z-10 mt-4">
                <h2 className="flex items-center gap-1 font-semibold text-foreground">
                  <span style={{ color: accentOf(profile, perkLevel) }}>{profile.display_name || profile.username || "User"}</span>
                  <VerifiedBadge isVerified={profile.is_verified} isOfficial={profile.is_official} badge={(profile as any).badge} premiumUntil={(profile as any).premium_until} premiumTier={(profile as any).premium_tier} />
                  <VerificationBadges email={profile.email_verified} phone={profile.phone_verified} className="ml-1" />
                  <StreakBadge userId={userId} />
                </h2>
                {profile.username && <p className="text-sm text-muted-foreground">@{profile.username}{followsYou && <span className="ml-2 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">Follows you</span>}</p>}
                {userId && <ListeningNow userId={userId} />}
                {profile.bio && <p className="mt-2 whitespace-pre-wrap text-sm text-foreground/80"><RichText text={profile.bio} /></p>}
                <ProfileLinksView links={asLinks((profile as { links?: unknown }).links)} />
                <ProfileSongPill song={profile.profile_song} level={perkLevel} />
                {userId && <PublicVibe userId={userId} />}
              </div>
              {user && user.id !== userId && (
                <div className="relative z-10 mt-4 space-y-2">
                  <div className="flex items-stretch gap-2">
                    <div className="min-w-0 flex-1 [&>button]:h-9 [&>button]:w-full [&>button]:rounded-xl [&>button]:text-sm [&>button]:font-semibold">
                      <FollowButton targetId={userId!} following={following} requested={requested} onRequestedChange={setRequested} onChange={(v) => { setFollowing(v); setFollowers(n => Math.max(0, n + (v ? 1 : -1))); if (isPrivate) setContentKey(k => k + 1); }} />
                    </div>
                    <button
                      onClick={() => navigate(`/messages?to=${userId}`)}
                      className="depth-press h-9 min-w-0 flex-1 rounded-xl liquid-glass text-sm font-semibold text-foreground"
                    >
                      Message
                    </button>
                    {profile.username && (
                      <button
                        onClick={() => void tipWithPrimePay(profile.username!)}
                        className="depth-press h-9 shrink-0 rounded-xl liquid-glass px-3 text-sm font-semibold text-amber-300"
                        aria-label="Tip with Prime Pay"
                      >
                        Tip
                      </button>
                    )}
                    <div className="shrink-0 [&_button]:flex [&_button]:h-9 [&_button]:w-10 [&_button]:items-center [&_button]:justify-center [&_button]:px-0 [&_button]:py-0">
                      <ProfileActionsMenu me={user.id} userId={userId!} name={profile.username || profile.display_name || "this account"} followsYou={followsYou}
                        onFollowerRemoved={() => setFollowsYou(false)} />
                    </div>
                  </div>
                  <ContactButtons p={profile} level={perkLevel} />
                  {lockedCount > 0 && !subscribedUntil && creatorPrice !== null && (
                    <button onClick={() => document.getElementById("creator-sub-btn")?.scrollIntoView({ behavior: "smooth", block: "center" })} className="flex w-full items-center gap-2 rounded-xl bg-primary/10 px-3 py-2 text-left text-xs text-primary">
                      <Lock className="h-4 w-4 shrink-0" /> {lockedCount} post{lockedCount === 1 ? "" : "s"} and reel{lockedCount === 1 ? "" : "s"} for subscribers only. Subscribe to see {lockedCount === 1 ? "it" : "them"}.
                    </button>
                  )}
                  {creatorPrice !== null && (
                    <div className="flex items-stretch gap-2">
                      {!isPlayBuild() && <button
                        id="creator-sub-btn"
                        onClick={() => setSubModalOpen(true)}
                        disabled={!!subscribedUntil}
                        className="depth-press h-9 min-w-0 flex-1 truncate rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-70"
                      >
                        {subscribedUntil
                          ? `Subscribed until ${new Date(subscribedUntil).toLocaleDateString()}`
                          : `Subscribe · ${creatorPrice.toLocaleString()} KES/month`}
                      </button>}
                      {!subscribedUntil && (
                        <button
                          onClick={() => void subscribeWithPrimePay(userId!)}
                          aria-label="Subscribe with your Prime Pay wallet"
                          className="depth-press h-9 shrink-0 rounded-xl liquid-glass px-3 text-sm font-semibold"
                        >
                          Prime Pay
                        </button>
                      )}
                      {subscribedUntil && (
                        <button
                          onClick={async () => {
                            if (!window.confirm("Unsubscribe? Your access to their subscriber-only posts ends now, and there is no refund for the current month.")) return;
                            const { error } = await supabase.rpc("creator_cancel_subscription", { _creator_id: userId! });
                            if (error) toast.error(error.message); else { setSubscribedUntil(null); toast.success("Unsubscribed"); }
                          }}
                          className="depth-press h-9 shrink-0 rounded-xl liquid-glass px-3 text-sm font-semibold text-red-300"
                        >
                          Unsubscribe
                        </button>
                      )}
                    </div>
                  )}
                  <SuggestedPeople me={user.id} profileId={userId!} myFollowing={myFollowing} setMyFollowing={setMyFollowing} />
                </div>
              )}
            </section>

            {locked ? (
              <div className="flex flex-col items-center border-t border-border px-6 py-16 text-center">
                <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-full border-2 border-foreground/70"><Lock className="h-6 w-6 text-foreground" /></span>
                <p className="font-semibold text-foreground">This account is private</p>
                <p className="mt-1 text-sm text-muted-foreground">{requested ? "Your follow request is waiting for approval." : "Follow this account to see their photos, reels and stories."}</p>
              </div>
            ) : (<>
            {userId && <StoryHighlights userId={userId} isOwner={user?.id === userId} className="px-4 pb-3 text-foreground" />}
            <div className="flex border-y border-border text-foreground">
              {([["posts", Grid3X3, "Posts"], ["reels", Film, "Reels"], ["tagged", UserSquare2, "Tagged"], ["shop", ShoppingBag, "Shop"], ["aura", Sparkles, "Aura"]] as const).map(([id, Icon, label]) => (
                <button key={id} onClick={() => setPtab(id)} className={`flex flex-1 items-center justify-center gap-1.5 py-3 text-xs font-semibold ${ptab === id ? "border-b-2 border-primary text-foreground" : "text-muted-foreground"}`}><Icon className="h-4 w-4" />{label}{id === "reels" ? ` · ${reels.length}` : ""}</button>
              ))}
            </div>
            {ptab === "reels" && (
              <>
                <div className="grid grid-cols-3 gap-2 p-3 text-center">
                  <div className="rounded-xl bg-secondary/60 py-2"><p className="text-base font-bold">{reels.length.toLocaleString()}</p><p className="text-[10px] text-muted-foreground">Reels</p></div>
                  <div className="rounded-xl bg-secondary/60 py-2"><p className="text-base font-bold">{reelViews.toLocaleString()}</p><p className="text-[10px] text-muted-foreground">Total views</p></div>
                  <div className="rounded-xl bg-secondary/60 py-2"><p className="text-base font-bold">{reelLikes.toLocaleString()}</p><p className="text-[10px] text-muted-foreground">Total likes</p></div>
                </div>
                {reels.length ? (
                  <div className="grid grid-cols-3 gap-0.5 p-0.5">
                    {reels.map((r) => (
                      <button key={r.id} onClick={() => setSelectedReelId(r.id)} aria-label="Open reel" className="relative aspect-[3/4] overflow-hidden bg-secondary">
                        <VideoThumb src={r.video_url} poster={r.thumbnail_url} />
                        <span className="absolute bottom-1 left-1.5 text-[10px] font-semibold text-white drop-shadow">▶ {(r.views_count ?? 0).toLocaleString()}</span>
                      </button>
                    ))}
                  </div>
                ) : <div className="py-16 text-center text-sm text-muted-foreground">No reels yet.</div>}
              </>
            )}
            {ptab === "shop" && userId && <ShopTab userId={userId} isOwner={user?.id === userId} />}
            {ptab === "aura" && userId && <AuraSection userId={userId} />}
            {ptab === "reels" || ptab === "shop" || ptab === "aura" ? null : (ptab === "tagged" ? tagged : posts).length ? (
              <div className="grid grid-cols-3 gap-0.5 p-0.5">
                {(ptab === "tagged" ? tagged : posts).map((post, index) => (
                  <motion.button
                    key={post.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: Math.min(index * 0.02, 0.3) }}
                    onClick={() => setSelectedPost(post)}
                    aria-label={`Open post${post.caption ? `: ${post.caption}` : ""}`}
                    className="relative aspect-square overflow-hidden bg-secondary"
                  >
                    {post.media_type === "video" ? (
                      <VideoThumb src={post.media_url} poster={(post as any).thumbnail_url} />
                    ) : post.media_url ? (
                      <img src={post.media_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <span translate="no" className="line-clamp-5 p-2 text-left text-xs text-foreground">{post.caption}</span>
                    )}
                    {ptab === "posts" && (post as { pinned_at?: string | null }).pinned_at ? (
                      <Pin className="absolute right-2 top-2 h-4 w-4 rotate-45 fill-white text-white drop-shadow" aria-label="Pinned" />
                    ) : post.media_type === "video" && (
                      <Film className="absolute right-2 top-2 h-4 w-4 text-white drop-shadow" />
                    )}
                    <span className="absolute bottom-1 left-1.5 text-[10px] font-semibold text-white drop-shadow">👁 {(post.views_count ?? 0).toLocaleString()}</span>
                  </motion.button>
                ))}
              </div>
            ) : (
              <div className="py-16 text-center text-sm text-muted-foreground">{ptab === "tagged" ? "No photos of them yet." : "No posts yet."}</div>
            )}
            </>)}
          </>
        )}
      </main>

      <ProfileReelsViewer
        open={selectedReelId !== null}
        reels={reels}
        initialReelId={selectedReelId}
        username={profile?.username}
        onClose={() => setSelectedReelId(null)}
      />
      <ProfilePostsViewer
        open={selectedPost !== null}
        posts={(ptab === "tagged" ? tagged : posts).map((post) => ({
          id: post.id,
          user_id: post.user_id,
          media_url: post.media_url,
          media_type: post.media_type,
          caption: post.caption,
          author: profile?.display_name || profile?.username,
          likes_count: post.likes_count,
          views_count: post.views_count,
          thumbnail_url: (post as any).thumbnail_url,
          music: post.music_title ? { title: post.music_title, artist: post.music_artist, art_url: post.music_art_url, stream_url: post.music_url, youtube_id: post.music_youtube_id, start: (post as any).music_start, len: (post as any).music_len } : null,
        }))}
        initialPostId={selectedPost?.id ?? null}
        username={profile?.username}
        onClose={() => setSelectedPost(null)}
      />
      </PullToRefresh>
      {listMode && userId && <FollowListDialog open onOpenChange={(o) => !o && setListMode(null)} mode={listMode} userId={userId} myFollowing={myFollowing} setMyFollowing={(s) => {
        setMyFollowing(s);
        // following/unfollowing this profile from its own list keeps the big button in step
        if (userId) { const now = s.has(userId); if (now !== following) { setFollowing(now); setFollowers((n) => Math.max(0, n + (now ? 1 : -1))); } }
      }} />}
      <GlassTabBar />
      {creatorPrice !== null && userId && (
        <TipAndSubscribeModal open={subModalOpen} onOpenChange={setSubModalOpen} mode="subscription" creatorId={userId} creatorName={profile?.display_name || profile?.username || "creator"} price={creatorPrice}
          onSuccess={() => { setSubscribedUntil(new Date(Date.now() + 30 * 86400000).toISOString()); }} />
      )}
    </div>
  );
};

export default PublicProfilePage;
