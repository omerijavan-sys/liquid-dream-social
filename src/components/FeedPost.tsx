import { useAuth } from "@/contexts/AuthContext";
import { feedMediaHeld, onFeedMediaResume } from "@/lib/mediaHold";
import AiTranslate from "@/components/AiTranslate";
import { useDataSaver } from "@/lib/dataSaver";
import { INLINE_VIDEO_ATTRS } from "@/utils/media";
import AiCover, { isBrokenMedia } from "@/components/AiCover";
import PostCarousel, { type CarouselItem } from "@/components/PostCarousel";
import VeriPulseLabel from "@/components/VeriPulseLabel";
import { BLANK_POSTER } from "@/lib/blankPoster";
import { useState, useRef, useCallback, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Heart, MessageCircle, Send, Bookmark, Volume2, VolumeX, MoreHorizontal, Link2, Flag, EyeOff, UserMinus, User, X, Maximize2, Eye, Rocket, Trash2, Pencil, Archive, Pin, PinOff, Star, BellOff, MessageSquareOff, HeartOff, FolderPlus, ShoppingBag, Shield, Users, BadgeCheck, Download, Languages } from "lucide-react";
import VideoDub from "@/features/i18n/VideoDub";
import { getVideoLanguage } from "@/features/i18n/appLanguage";
import { downloadMedia, runDownload } from "@/utils/download";
import RichText from "@/components/RichText";
import { readPreference } from "@/utils/preferences";
import { isSaved, loadSaved, setSaved as storeSaved, subscribeSaved } from "@/lib/saves";
import { setOnList } from "@/lib/people";
import { EditPostDialog, SaveToCollectionDialog } from "@/components/PostOwnerTools";
import { useMute } from "@/contexts/MuteContext";
import VerifiedBadge from "@/components/VerifiedBadge";
import { PremiumBigHeart, PremiumHeart } from "@/components/PremiumHeart";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import CommentsSection from "@/components/CommentsSection";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import MediaViewer from "@/components/MediaViewer";
import PostMusicPlayer from "@/components/PostMusicPlayer";
import ShareSheet from "@/components/ShareSheet";
import { postUrl } from "@/features/shared/whatsappStatus";
import type { PostMusic } from "@/components/PostMusicPlayer";
import { BOOSTS } from "@/lib/extreme";
import ReportDialog from "@/components/ReportDialog";
import CreatorTipButton from "@/components/CreatorTipButton";
import PostCrushButton from "@/features/connect/PostCrushButton";
import { CrushLinkButton } from "@/features/connect/CrushLink";
import { findCrushLink } from "@/features/connect/links";
import { CollabNames, ProductSheet, usePostExtras } from "@/features/shop/PostExtras";
import { useRoles } from "@/hooks/useRole";
import AdminUserSheet from "@/features/admin/AdminUserSheet";
import { deleteContent } from "@/features/admin/adminActions";

interface FeedPostProps {
  allowComments?: boolean;
  hideLikes?: boolean;
  location?: string | null;
  image: string;
  poster?: string | null;
  mediaType?: string;
  username: string;
  avatar: string;
  caption: string;
  likes: number;
  comments: number;
  timeAgo: string;
  index: number;
  autoPlay?: boolean;
  postId?: string;
  isVerified?: boolean | null;
  isOfficial?: boolean | null;
  badge?: string | null;
  premiumUntil?: string | null;
  premiumTier?: string | null;
  authorId?: string;
  handle?: string | null;
  bio?: string | null;
  music?: PostMusic | null;
  views?: number;
  mediaItems?: CarouselItem[] | null;
  altText?: string | null;
  pinned?: boolean;
  /** Shown because its owner paid to boost it: a small "Boosted" label (or "Trending" for a Trending boost). */
  boosted?: "starter" | "explore" | "trending" | string | null;
  /** Posted as a group by one of its admins: the group leads the header, the admin is named underneath. */
  group?: { id: string; name: string; avatar_url: string | null; is_verified?: boolean } | null;
  /** The creator allows downloads (their own posts can always be downloaded). */
  allowDownload?: boolean;
}

const HIDDEN_KEY = "primegram:hiddenPosts";
const readSet = (k: string) => { try { return new Set<string>(JSON.parse(localStorage.getItem(k) || "[]")); } catch { return new Set<string>(); } };
const writeSet = (k: string, s: Set<string>) => localStorage.setItem(k, JSON.stringify([...s]));

const Avatar = ({ avatar, username, size = "w-9 h-9 text-sm" }: { avatar: string; username: string; size?: string }) =>
  (avatar.startsWith("http") || avatar.startsWith("data:image/")) ? (
    <img src={avatar} alt={username} className={`${size} rounded-full object-cover`} />
  ) : (
    <div className={`${size} rounded-full bg-gradient-to-br from-primary to-accent flex items-center justify-center text-primary-foreground font-semibold`}>{avatar}</div>
  );

const FeedPost = ({ image, poster, mediaType = "image", username, avatar, caption, likes, comments, timeAgo, index, autoPlay = true, postId, isVerified, isOfficial, badge, premiumUntil, premiumTier, authorId, music, views = 0, mediaItems, allowComments = true, hideLikes = false, location = null, altText = null, pinned = false, group = null, allowDownload = true, boosted = null }: FeedPostProps) => {
  const { user: authUser } = useAuth();
  const coverImg = poster || undefined;
  const navigate = useNavigate();
  const { muted, toggleMuted } = useMute();
  const [me, setMe] = useState<string | null>(null);
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(() => !!postId && isSaved(postId));
  const [captionText, setCaptionText] = useState(caption);
  const [alt, setAlt] = useState(altText);
  const [isPinned, setIsPinned] = useState(pinned);
  const [likesHidden, setLikesHidden] = useState(hideLikes);
  // Settings › Like counts: the viewer can hide counts on everyone else's posts.
  const [hideOthersCounts] = useState(() => readPreference("hide-like-counts", false));
  const [commentsOn, setCommentsOn] = useState(allowComments);
  const [editOpen, setEditOpen] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(false);
  useEffect(() => {
    if (!postId) return;
    void loadSaved(authUser?.id);
    const sync = () => setSaved(isSaved(postId));
    sync();
    return subscribeSaved(sync);
  }, [postId, authUser?.id]);
  const [hidden, setHidden] = useState(() => !!postId && readSet(HIDDEN_KEY).has(postId));
  const [likeCount, setLikeCount] = useState(likes);
  const [showHeart, setShowHeart] = useState(false);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const lastTap = useRef(0);
  const tapTimer = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [dub, setDub] = useState(false); // voice translation of this video
  const [showComments, setShowComments] = useState(false);
  const [commentCount, setCommentCount] = useState(comments);
  const [fullPost, setFullPost] = useState(false);
  const [following, setFollowing] = useState(false);
  const [viewCount, setViewCount] = useState(views);
  const [boostOpen, setBoostOpen] = useState(false);

  const boostPost = async (tier: string) => {
    if (!postId) return;
    const { error } = await supabase.rpc("prime_boost", { _post_id: postId, _tier: tier });
    if (error) {
      toast.error(error.message || "Couldn't boost this post");
      return;
    }
    toast.success("Post boost is live");
    setBoostOpen(false);
  };

  const isVideo = mediaType === "video";
  // The original file is saved as-is. "Downloading…" shows briefly, then the save finishes in the background.
  const downloadPost = () => runDownload(
    () => downloadMedia(image, isVideo ? "video" : "image", `primegram-${String(postId ?? Date.now()).slice(0, 8)}`),
    "Couldn't download this post",
  );
  // An Aurora Crush link shows as a button, so the words are shown without the address.
  const crushLinked = findCrushLink(captionText);
  const words = crushLinked ? crushLinked.rest : captionText;
  const postLink = postId ? postUrl(postId) : window.location.origin;

  // Load my like + follow state and the real comment count.
  useEffect(() => {
    if (!postId) return;
    let cancelled = false;
    (async () => {
      const user = authUser; // from the app-wide session: no extra auth-server call (and no auth lock) per post
      if (cancelled) return;
      setMe(user?.id ?? null);
      const [likeRes, countRes, followRes] = await Promise.all([
        user ? supabase.from("post_likes").select("id").eq("post_id", postId).eq("user_id", user.id).maybeSingle() : Promise.resolve({ data: null }),
        supabase.from("post_comments").select("id", { count: "exact", head: true }).eq("post_id", postId),
        user && authorId ? supabase.from("follows").select("id").eq("follower_id", user.id).eq("following_id", authorId).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      if (cancelled) return;
      setLiked(!!likeRes.data);
      if (typeof (countRes as any).count === "number") setCommentCount((countRes as any).count);
      setFollowing(!!followRes.data);
    })();
    return () => { cancelled = true; };
  }, [postId, authorId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setViewCount(views), [views]);
  const { collabs, products } = usePostExtras(postId);
  const [shopOpen, setShopOpen] = useState(false);

  useEffect(() => {
    if (!fullPost || !postId) return;
    let cancelled = false;
    supabase.rpc("register_post_view", { _post_id: postId }).then(({ data, error }) => {
      if (cancelled) return;
      if (error) {
        toast.error("Couldn't record this view");
        return;
      }
      setViewCount(data);
    });
    return () => { cancelled = true; };
  }, [fullPost, postId]);

  const setLike = async (next: boolean) => {
    if (!postId) return;
    if (!me) return toast.error("Sign in to like posts");
    setLiked(next);
    setLikeCount((c) => Math.max(0, c + (next ? 1 : -1)));
    const { error } = next
      ? await supabase.from("post_likes").insert({ post_id: postId, user_id: me })
      : await supabase.from("post_likes").delete().eq("post_id", postId).eq("user_id", me);
    if (error && !error.message.includes("duplicate")) {
      setLiked(!next);
      setLikeCount((c) => Math.max(0, c + (next ? -1 : 1)));
      toast.error("Couldn't update like");
    }
  };

  const toggleSave = async () => {
    if (!postId) return;
    if (!me) { toast.error("Sign in to save posts"); return; }
    const next = !saved;
    try {
      await storeSaved(me, postId, next);
      toast.success(next ? "Saved" : "Removed from saved", next ? { action: { label: "Add to collection", onClick: () => setCollectionOpen(true) } } : undefined);
    } catch {
      toast.error("Couldn't update saved posts");
    }
  };

  // Owner tools: the same switches Instagram puts in the post menu.
  const updatePost = async (patch: Record<string, unknown>, done: string) => {
    if (!postId || !me) return false;
    const { error } = await supabase.from("posts").update(patch as never).eq("id", postId).eq("user_id", me);
    if (error) { toast.error(error.message.includes("up to 3") ? "You can pin up to 3 posts" : "Couldn't update the post"); return false; }
    toast.success(done);
    window.dispatchEvent(new Event("prime:posted"));
    return true;
  };
  const archiveOwn = async () => { if (await updatePost({ archived_at: new Date().toISOString(), pinned_at: null }, "Archived. Only you can see it now (Settings › Archive).")) setHidden(true); };
  const togglePin = async () => { if (await updatePost({ pinned_at: isPinned ? null : new Date().toISOString() }, isPinned ? "Unpinned" : "Pinned to your profile")) setIsPinned(!isPinned); };
  const toggleLikeCount = async () => { if (await updatePost({ hide_likes: !likesHidden }, likesHidden ? "Like count shown" : "Like count hidden")) setLikesHidden(!likesHidden); };
  const toggleCommenting = async () => { if (await updatePost({ allow_comments: !commentsOn }, commentsOn ? "Commenting turned off" : "Commenting turned on")) setCommentsOn(!commentsOn); };

  const addFavorite = async () => {
    if (!me || !authorId) return;
    try { await setOnList(me, "user_favorites", authorId, true); toast.success(`Added ${username} to Favorites`); } catch (e) { toast.error((e as Error).message || "Couldn't add to Favorites"); }
  };
  const muteAuthor = async () => {
    if (!me || !authorId) return;
    try {
      await setOnList(me, "user_mutes", authorId, true);
      setHidden(true);
      toast.success(`Muted ${username}. You can unmute in Settings › Muted accounts.`);
    } catch { toast.error("Couldn't mute"); }
  };

  const [shareOpen, setShareOpen] = useState(false);
  const sharePost = () => { if (postId) setShareOpen(true); else void navigator.clipboard.writeText(postLink).then(() => toast.success("Link copied")); };

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(postLink); toast.success("Link copied"); } catch { toast.error("Couldn't copy link"); }
  };

  const hidePost = () => {
    if (!postId) return;
    const s = readSet(HIDDEN_KEY); s.add(postId); writeSet(HIDDEN_KEY, s);
    setHidden(true);
    toast.success("Post hidden");
  };

  const unfollow = async () => {
    if (!me || !authorId) return;
    await supabase.from("follows").delete().eq("follower_id", me).eq("following_id", authorId);
    setFollowing(false);
    toast.success(`Unfollowed ${username}`);
  };

  const [reportOpen, setReportOpen] = useState(false);
  const report = () => { if (!postId) { toast.error("This post can't be reported"); return; } setReportOpen(true); };
  // Admins moderate right from the feed: remove someone's post or open their admin tools.
  const { isModerator } = useRoles();
  const [adminOpen, setAdminOpen] = useState(false);
  const adminDelete = async () => {
    if (!postId || !window.confirm(`Remove this post by ${username}? This can't be undone.`)) return;
    try { await deleteContent("posts", postId); setHidden(true); toast.success("Post removed"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't remove the post"); }
  };

  const deleteOwn = async () => {
    if (!postId || !me || authorId !== me) return;
    if (!window.confirm("Delete this post? This can't be undone.")) return;
    const { error } = await supabase.from("posts").delete().eq("id", postId).eq("user_id", me);
    if (error) { toast.error("Couldn't delete the post"); return; }
    setHidden(true);
    toast.success("Post deleted");
    window.dispatchEvent(new Event("prime:posted"));
  };

  // Autoplay when visible.
  // Only keep the <video> loaded while the post is near the screen — dozens of decoders at once is what made scrolling lag.
  const wrapRef = useRef<HTMLDivElement>(null);
  const recoverRef = useRef(false);
  const [near, setNear] = useState(false);
  // "stalled" also fires while a video plays happily from what it already downloaded (slow servers do this a lot):
  // only show buffering when it really has nothing left to play.
  const starved = (v: HTMLVideoElement) => v.readyState < 3 && !v.ended;
  const [noPicture, setNoPicture] = useState(false);
  useEffect(() => {
    if (!isVideo || !wrapRef.current) return;
    const obs = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "75% 0px", threshold: 0 });
    obs.observe(wrapRef.current);
    return () => obs.disconnect();
  }, [isVideo]);
  const saver = useDataSaver();
  const visibleRef = useRef(false);
  useEffect(() => {
    if (!isVideo || !autoPlay || saver || !wrapRef.current) return;
    const obs = new IntersectionObserver(([entry]) => {
      const el = videoRef.current;
      const active = entry.isIntersecting && entry.intersectionRatio >= 0.65;
      setIsVisible(active);
      visibleRef.current = active;
      if (active && feedMediaHeld()) return; // a story or your music has the screen: stay paused
      if (active) { setVideoLoading(true); el?.play().catch(() => setVideoLoading(false)); }
      else { setVideoLoading(false); if (el) { el.pause(); el.preload = "none"; } }
    }, { threshold: [0, 0.65, 1] });
    obs.observe(wrapRef.current);
    const off = onFeedMediaResume(() => { if (visibleRef.current) void videoRef.current?.play().catch(() => {}); });
    return () => { obs.disconnect(); off(); };
  }, [isVideo, autoPlay, near, saver]);

  const togglePlayPause = () => {
    const v = videoRef.current; if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  // Double tap = like; single tap = open full screen (images) / play-pause (videos).
  const handleTap = useCallback(() => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      if (tapTimer.current) { clearTimeout(tapTimer.current); tapTimer.current = null; }
      if (!liked) void setLike(true);
      setShowHeart(true);
      setTimeout(() => setShowHeart(false), 800);
    } else {
      tapTimer.current = window.setTimeout(() => {
        tapTimer.current = null;
        if (isVideo) togglePlayPause(); else setFullPost(true);
      }, 300);
    }
    lastTap.current = now;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liked, isVideo, me]);

  if (hidden) return null;

  const openProfile = () => authorId && navigate(`/profile/${authorId}`);

  return (
    <motion.div
      initial={{ opacity: 0, y: 40 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 5) * 0.08, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      className="mb-6"
    >
      <div className="liquid-glass rounded-[1.5rem] overflow-hidden">
        <div className="flex items-center gap-3 p-4 relative z-10">
          {group ? (
            <button onClick={() => navigate(`/messages?group=${group.id}`)} aria-label={`${group.name} group`} className="depth-press relative">
              <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-secondary">{group.avatar_url ? <img src={group.avatar_url} alt="" className="h-full w-full object-cover" /> : <Users className="h-4 w-4" />}</span>
              <span className="absolute -bottom-1 -right-1 overflow-hidden rounded-full ring-2 ring-background"><Avatar avatar={avatar} username={username} size="w-4 h-4 text-[8px]" /></span>
            </button>
          ) : (
          <button onClick={openProfile} aria-label={`Open ${username}'s profile`} className="depth-press">
            <Avatar avatar={avatar} username={username} />
          </button>
          )}
          <div className="flex-1 min-w-0 text-left">
            {group && (
              <button onClick={() => navigate(`/messages?group=${group.id}`)} className="block max-w-full text-left">
                <p className="flex items-center gap-1 truncate text-sm font-semibold text-foreground"><span className="truncate">{group.name}</span>{group.is_verified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-label="Verified group" />}<span className="shrink-0 rounded bg-secondary px-1 text-[9px] font-bold uppercase text-muted-foreground">Group</span></p>
              </button>
            )}
            <button onClick={openProfile} className={group ? "block max-w-full text-left text-xs text-muted-foreground" : "block max-w-full text-left"}>
              {group ? <span className="flex items-center gap-1 truncate">by {username}<VerifiedBadge isVerified={isVerified} isOfficial={isOfficial} badge={badge} premiumUntil={premiumUntil} premiumTier={premiumTier} /></span> : (
              <p className="text-sm font-semibold text-foreground truncate flex items-center gap-1">
                {username}
                <VerifiedBadge isVerified={isVerified} isOfficial={isOfficial} badge={badge} premiumUntil={premiumUntil} premiumTier={premiumTier} />
                <CollabNames collabs={collabs} />
              </p>
              )}
            </button>
            {music?.title ? <PostMusicPlayer music={music} videoRef={isVideo ? videoRef : undefined} /> : location ? <p className="text-caption text-muted-foreground truncate">{location}</p> : <p className="text-caption text-muted-foreground">{timeAgo}</p>}
          </div>
          {mediaType !== "text" && <VeriPulseLabel kind="post" id={postId} />}
          {boosted && <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">{boosted === "trending" ? "Trending" : "Boosted"}</span>}
          {isPinned && <Pin className="h-4 w-4 rotate-45 text-muted-foreground" aria-label="Pinned" />}
          {products.length > 0 && (
            <button type="button" onClick={() => setShopOpen(true)} aria-label={`View ${products.length} products`} className="depth-press flex h-8 items-center gap-1 rounded-full bg-primary/15 px-2.5 text-xs font-semibold text-primary">
              <ShoppingBag className="h-4 w-4" />Shop
            </button>
          )}
          {shopOpen && <ProductSheet products={products} sellerId={authorId} onClose={() => setShopOpen(false)} />}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button aria-label="Post options" className="depth-press w-8 h-8 flex items-center justify-center rounded-full liquid-glass-subtle">
                <MoreHorizontal className="w-4 h-4 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={() => void toggleSave()}><Bookmark className="w-4 h-4 mr-2" />{saved ? "Unsave post" : "Save post"}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setCollectionOpen(true)}><FolderPlus className="w-4 h-4 mr-2" />Save to collection</DropdownMenuItem>
              {(allowDownload || (authorId && authorId === me)) && image && <DropdownMenuItem onClick={() => void downloadPost()}><Download className="w-4 h-4 mr-2" />Download</DropdownMenuItem>}
              {isVideo && postId && <DropdownMenuItem onClick={() => setDub((d) => !d)}><Languages className="w-4 h-4 mr-2" />{dub ? "Stop voice translation" : "Translate the voice"}</DropdownMenuItem>}
              {authorId && authorId === me && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setEditOpen(true)}><Pencil className="w-4 h-4 mr-2" />Edit</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void togglePin()}>{isPinned ? <PinOff className="w-4 h-4 mr-2" /> : <Pin className="w-4 h-4 mr-2" />}{isPinned ? "Unpin from profile" : "Pin to your profile"}</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void archiveOwn()}><Archive className="w-4 h-4 mr-2" />Archive</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void toggleLikeCount()}><HeartOff className="w-4 h-4 mr-2" />{likesHidden ? "Unhide like count" : "Hide like count"}</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void toggleCommenting()}><MessageSquareOff className="w-4 h-4 mr-2" />{commentsOn ? "Turn off commenting" : "Turn on commenting"}</DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem onClick={copyLink}><Link2 className="w-4 h-4 mr-2" />Copy link</DropdownMenuItem>
              <DropdownMenuItem onClick={sharePost}><Send className="w-4 h-4 mr-2" />Share to…</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setFullPost(true)}><Maximize2 className="w-4 h-4 mr-2" />View full screen</DropdownMenuItem>
              {authorId && <DropdownMenuItem onClick={openProfile}><User className="w-4 h-4 mr-2" />About this account</DropdownMenuItem>}
              {authorId && me && authorId !== me && <DropdownMenuItem onClick={() => void addFavorite()}><Star className="w-4 h-4 mr-2" />Add to Favorites</DropdownMenuItem>}
              {authorId && me && authorId !== me && <DropdownMenuItem onClick={() => void muteAuthor()}><BellOff className="w-4 h-4 mr-2" />Mute {username}</DropdownMenuItem>}
              {following && authorId !== me && <DropdownMenuItem onClick={unfollow}><UserMinus className="w-4 h-4 mr-2" />Unfollow</DropdownMenuItem>}
              <DropdownMenuItem onClick={hidePost}><EyeOff className="w-4 h-4 mr-2" />Not interested</DropdownMenuItem>
              <DropdownMenuSeparator />
              {authorId && authorId === me
                ? <DropdownMenuItem onClick={() => void deleteOwn()} className="text-destructive focus:text-destructive"><Trash2 className="w-4 h-4 mr-2" />Delete post</DropdownMenuItem>
                : <DropdownMenuItem onClick={report} className="text-destructive focus:text-destructive"><Flag className="w-4 h-4 mr-2" />Report</DropdownMenuItem>}
              {isModerator && authorId && authorId !== me && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setAdminOpen(true)} className="text-red-400 focus:text-red-400"><Shield className="w-4 h-4 mr-2" />Admin: manage {username}</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void adminDelete()} className="text-red-400 focus:text-red-400"><Trash2 className="w-4 h-4 mr-2" />Admin: remove post</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} targetType="post" targetId={postId} />
          {adminOpen && authorId && <AdminUserSheet userId={authorId} onClose={() => setAdminOpen(false)} />}
          {postId && authorId === me && (
            <EditPostDialog open={editOpen} onOpenChange={setEditOpen} postId={postId} caption={captionText} altText={alt} showAlt={mediaType !== "text" && !!image}
              onSaved={(c, a) => { setCaptionText(c); setAlt(a); }} />
          )}
          {postId && me && <SaveToCollectionDialog open={collectionOpen} onOpenChange={setCollectionOpen} me={me} postId={postId} />}
        </div>

        <div className="relative bg-background/40 flex items-center justify-center" onClick={handleTap}>
          {mediaType === "text" || !image ? (
            <div className="w-full min-h-40 px-6 py-10 flex items-center justify-center">
              <p className="max-w-prose whitespace-pre-wrap text-center text-lg text-foreground">{words || "Send me an anonymous note 💘"}</p>
            </div>
          ) : isBrokenMedia(image) || imgFailed ? (
            <AiCover postId={String(postId)} caption={words} username={username} />
          ) : mediaItems && mediaItems.length > 1 ? (
            <PostCarousel items={mediaItems} alt={`Post by ${username}`} />
          ) : isVideo ? (
            <div ref={wrapRef} className="relative w-full">
              {!near ? (
                coverImg
                  ? <img src={coverImg} alt="" loading="lazy" decoding="async" className="w-full h-auto max-h-[75vh] min-h-[30vh] object-contain bg-background" />
                  : <div className="aspect-[4/5] w-full bg-secondary/40" />
              ) : (
              <video
                ref={videoRef}
                src={image}
                poster={coverImg || BLANK_POSTER}
                className="w-full h-auto max-h-[75vh] object-contain bg-background"
                {...INLINE_VIDEO_ATTRS}
                muted={muted}
                loop
                preload={saver ? "none" : isVisible ? "auto" : "metadata"}
                style={{ willChange: "transform", transform: "translateZ(0)" }}
                onStalled={e => { if (isVisible && starved(e.currentTarget)) { setVideoLoading(true); recoverRef.current = true; } }}
                onCanPlay={e => { setVideoLoading(false); setVideoError(false); if (recoverRef.current) { recoverRef.current = false; void e.currentTarget.play().catch(() => {}); } }}
                onLoadedData={() => setVideoLoading(false)}
                onLoadedMetadata={e => setNoPicture(e.currentTarget.videoWidth === 0)}
                onWaiting={e => { if (isVisible && starved(e.currentTarget)) { setVideoLoading(true); recoverRef.current = true; } }}
                onPlaying={() => { setVideoLoading(false); setVideoError(false); }}
                onTimeUpdate={() => { if (videoLoading) setVideoLoading(false); }}
                onError={() => { setVideoLoading(false); setVideoError(true); }}
              />
              )}
              {/* This phone can't show this video's picture (e.g. an H.265 upload): show the cover instead of a black box while the sound plays. */}
              {near && noPicture && coverImg && <img src={coverImg} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-contain bg-background" />}
              {videoLoading && (
                <div role="status" aria-label="Buffering video" className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden pointer-events-none">
                  <div className="h-full w-1/3 animate-[loadbar_1s_ease-in-out_infinite] bg-primary" />
                </div>
              )}
              {videoError && isVisible && (
                <button
                  type="button"
                  onClick={event => {
                    event.stopPropagation();
                    const video = videoRef.current;
                    if (!video) return;
                    setVideoError(false);
                    setVideoLoading(true);
                    video.load();
                    void video.play().catch(() => { setVideoLoading(false); setVideoError(true); });
                  }}
                  className="absolute inset-0 z-10 flex items-center justify-center bg-black/35 text-sm font-semibold text-white"
                >
                  Video didn&apos;t load. Tap to retry
                </button>
              )}
              <button
                onClick={(e) => { e.stopPropagation(); toggleMuted(); }}
                className="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/55 flex items-center justify-center depth-press"
                aria-label={muted ? "Unmute videos" : "Mute videos"}
              >
                {muted ? <VolumeX className="w-4 h-4 text-foreground" /> : <Volume2 className="w-4 h-4 text-foreground" />}
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setFullPost(true); }}
                className="absolute bottom-2 left-2 w-8 h-8 rounded-full bg-black/55 flex items-center justify-center depth-press"
                aria-label="Full screen"
              >
                <Maximize2 className="w-4 h-4 text-foreground" />
              </button>
              {dub && near && postId && <VideoDub kind="post" id={postId} video={videoRef.current} lang={getVideoLanguage()} onOff={() => setDub(false)} />}
            </div>
          ) : (
            // Natural aspect ratio: square, portrait, landscape and panoramas all show whole.
            <img src={image} alt={alt || `Post by ${username}`} className="w-full h-auto max-h-[75vh] object-contain" loading="lazy" decoding="async" onError={() => setImgFailed(true)} />
          )}
          <AnimatePresence>
            {showHeart && (
              <motion.div
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 1.5, opacity: 0 }}
                transition={{ duration: 0.4 }}
                className="absolute inset-0 flex items-center justify-center pointer-events-none"
              >
                <PremiumBigHeart />
              </motion.div>
            )}
          </AnimatePresence>
          {postId && authorId === me && (isVideo || (mediaType === "image" && image)) && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setBoostOpen(true);
              }}
              aria-label="Boost this post"
              title="Boost this post"
              className="absolute left-3 top-3 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-background/90 text-primary shadow-lg"
            >
              <Rocket className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="p-4 relative z-10">
          <div className="flex items-center gap-4 mb-3">
            <button onClick={() => setLike(!liked)} className="depth-press" aria-label={liked ? "Unlike" : "Like"}>
              <motion.div animate={liked ? { scale: [1, 1.3, 0.9, 1] } : {}} transition={{ duration: 0.4 }}>
                <PremiumHeart liked={liked} />
              </motion.div>
            </button>
            <button onClick={() => { if (!commentsOn) { toast.info("Comments are turned off for this post"); return; } setShowComments((s) => !s); }} className={`depth-press ${commentsOn ? "" : "opacity-50"}`} aria-label="Comments"><MessageCircle className="w-6 h-6 text-foreground" /></button>
            <button onClick={sharePost} className="depth-press" aria-label="Share"><Send className="w-6 h-6 text-foreground" /></button>
            {authorId && <CreatorTipButton creatorId={authorId} creatorName={username} />}
            {me && authorId && authorId !== me && <PostCrushButton me={me} authorId={authorId} username={username} />}
            <div className="flex-1" />
            <button onClick={() => void toggleSave()} className="depth-press" aria-label={saved ? "Unsave" : "Save"}>
              <Bookmark className={`w-6 h-6 transition-colors ${saved ? "fill-foreground text-foreground" : "text-foreground"}`} />
            </button>
          </div>
          {(authorId === me || (!likesHidden && !hideOthersCounts)) && <p className="text-sm font-semibold text-foreground mb-1">{likeCount.toLocaleString()} {likeCount === 1 ? "like" : "likes"}</p>}
          {words && (
            <p className="text-sm text-foreground/90">
              <span className="font-semibold">{username}</span>{" "}
              <RichText text={words} className="text-foreground/80 whitespace-pre-wrap" />
            </p>
          )}
          {words && <AiTranslate text={words} className="mb-1 block" />}
          {crushLinked && <div className="my-2"><CrushLinkButton url={crushLinked.url} username={username} /></div>}
          {commentsOn && !showComments && commentCount > 0 && (
            <button onClick={() => setShowComments(true)} className="text-sm text-muted-foreground mt-1">View all {commentCount} comments</button>
          )}
          {commentsOn && showComments && postId && <CommentsSection postId={postId} postOwnerId={authorId} onCountChange={setCommentCount} />}
          <p className="mt-2 flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
            <span>{timeAgo}</span>
            <span aria-label={`${viewCount.toLocaleString()} views`} className="flex items-center gap-1">
              <Eye className="h-3 w-3" /> {viewCount.toLocaleString()}
            </span>
          </p>
        </div>
      </div>

      <Dialog open={boostOpen} onOpenChange={setBoostOpen}>
        <DialogContent>
          <DialogTitle>Boost this post</DialogTitle>
          <div className="space-y-3">
            {BOOSTS.map((boost) => (
              <div key={boost.id} className="flex items-center justify-between gap-3 rounded-xl bg-secondary/60 p-3">
                <div>
                  <p className="font-semibold text-primary">{boost.name}</p>
                  <p className="text-xs text-muted-foreground">{boost.views.toLocaleString()} views · {boost.perk}</p>
                </div>
                <Button onClick={() => void boostPost(boost.id)}>{boost.price} KES</Button>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Full-screen post */}
      <Dialog open={fullPost && !(isVideo && !!postId)} onOpenChange={setFullPost}>
        <DialogContent className="max-w-none w-screen h-dvh p-0 border-0 rounded-none bg-background/95 flex flex-col [&>button]:hidden">
          <DialogTitle className="sr-only">Post by {username}</DialogTitle>
          <div className="flex items-center gap-3 p-4">
          <button onClick={() => { setFullPost(false); openProfile(); }} aria-label={`Open ${username}'s profile`}><Avatar avatar={avatar} username={username} /></button>
            <div className="flex-1 min-w-0">
            <button onClick={() => { setFullPost(false); openProfile(); }} className="text-left text-sm font-semibold text-foreground flex items-center gap-1">{username}<VerifiedBadge isVerified={isVerified} isOfficial={isOfficial} badge={badge} premiumUntil={premiumUntil} premiumTier={premiumTier} /></button>
              <p className="text-caption text-muted-foreground">{timeAgo}</p>
            </div>
            <button onClick={() => setFullPost(false)} aria-label="Close" className="depth-press w-9 h-9 rounded-full liquid-glass flex items-center justify-center"><X className="w-5 h-5 text-foreground" /></button>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center">
            {mediaType === "text" || !image
              ? <p className="max-w-2xl whitespace-pre-wrap p-8 text-center text-lg text-foreground">{words || "Send me an anonymous note 💘"}</p>
              : isVideo
                ? <video src={image} controls autoPlay playsInline muted={muted} className="max-w-full max-h-full object-contain" />
                : <img src={image} alt={alt || `Post by ${username}`} className="max-w-full max-h-full object-contain" />}
          </div>
          <div className="p-4 space-y-2 max-h-[40vh] overflow-y-auto">
            <div className="flex items-center gap-4">
              <button onClick={() => setLike(!liked)} aria-label="Like"><PremiumHeart liked={liked} /></button>
              <button onClick={sharePost} aria-label="Share"><Send className="w-6 h-6 text-foreground" /></button>
              <div className="flex-1" />
              <button onClick={() => void toggleSave()} aria-label="Save"><Bookmark className={`w-6 h-6 ${saved ? "fill-foreground" : ""} text-foreground`} /></button>
            </div>
            <p className="text-sm font-semibold text-foreground">{(likesHidden || hideOthersCounts) && authorId !== me ? "Liked by others" : `${likeCount.toLocaleString()} likes`}</p>
            <p className="flex items-center gap-1 text-xs text-muted-foreground"><Eye className="h-3.5 w-3.5" />{viewCount.toLocaleString()} views</p>
            {words && <p className="text-sm text-foreground/80"><span className="font-semibold">{username}</span> <RichText text={words} className="whitespace-pre-wrap" /></p>}
            {crushLinked && <CrushLinkButton url={crushLinked.url} username={username} />}
            {postId && commentsOn && <CommentsSection postId={postId} postOwnerId={authorId} onCountChange={setCommentCount} />}
          </div>
        </DialogContent>
      </Dialog>
      {isVideo && postId && fullPost && (
        <MediaViewer onClose={() => setFullPost(false)} post={{ id: postId, media_url: image, media_type: "video", caption, author: username, likes_count: likeCount, views_count: viewCount, music: music ?? null }} />
      )}
      {postId && <ShareSheet open={shareOpen} onOpenChange={setShareOpen} target={{ kind: "post", id: postId, mediaUrl: image, mediaType, caption, username, link: postLink }} />}
    </motion.div>
  );
};

export default FeedPost;
