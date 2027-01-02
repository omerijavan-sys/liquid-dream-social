import { isPlayBuild } from "@/utils/playStore";
import { useCanPostForSubscribers } from "@/features/creator/subscriberContent";
import { mediaStorage } from "@/lib/mediaStorage";
import { dropDeadMedia } from "@/lib/oldMedia";
import { createPortal } from "react-dom";
import { getBlockedIds } from "@/utils/blocks";
import type { Tables } from "@/integrations/supabase/types";
import { trackEvent } from "@/utils/telemetry";
import ReportDialog from "@/components/ReportDialog";
import { BLANK_POSTER } from "@/lib/blankPoster";
import PostMusicPlayer from "@/components/PostMusicPlayer";
import MusicClipPicker from "@/components/MusicClipPicker";
import MusicPicker, { type PickedTrack } from "@/components/MusicPicker";
import { useMute } from "@/contexts/MuteContext";
import ShareSheet from "@/components/ShareSheet";
import { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { PremiumBigHeart, PremiumHeart } from "@/components/PremiumHeart";
import { ArrowLeft, RefreshCw, Plus, X, Film, Upload, Heart, MessageCircle, Send, Volume2, VolumeX, Loader2, Download, Flag, Play, Trash2, Repeat2, Bookmark, MoreHorizontal, ThumbsUp, ThumbsDown, Sparkles, HandCoins, Link2, Music2, Pencil, MessageCircleOff, HeartOff, UserRound, Gauge, MapPin, Shield, Repeat, Columns2, Captions, Users, Mic, Languages } from "lucide-react";
import VoiceoverRecorder from "@/features/reels/VoiceoverRecorder";
import { voiceMix, type Voiceover } from "@/features/reels/voiceover";
import RemixRecorder, { type RemixSource } from "@/features/reels/RemixRecorder";
import { canRemixReel, remixCreditLabel, type RemixMode } from "@/features/reels/remix";
import { useRoles } from "@/hooks/useRole";
import AdminUserSheet from "@/features/admin/AdminUserSheet";
import { deleteContent } from "@/features/admin/adminActions";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import TipAndSubscribeModal from "@/components/TipAndSubscribeModal";
import { FollowButton } from "@/components/FollowListDialog";
import RichText from "@/components/RichText";
import VerifiedBadge from "@/components/VerifiedBadge";
import { timeAgo } from "@/utils/timeAgo";
import { listIds } from "@/lib/people";
import { getRequestedIds } from "@/lib/follow";
import { formatCount, ReelProgress, ReelCaption, ReelSubtitles } from "@/features/reels/ReelBits";
import { runInBackground } from "@/utils/backgroundUpload";
import { countReelView } from "@/utils/reelViews";
import FilterStrip from "@/components/FilterStrip";
import { bakeVideoFilter, compressVideo } from "@/utils/bakeVideo";
import { bakeMusic, markBaked, songUrl } from "@/utils/bakeMusic";
import { downloadMedia, runDownload } from "@/utils/download";
import { captureVideoThumb } from "@/utils/videoThumb";
import { uploadVideoCover } from "@/utils/videoThumb";
import { suggestCaptions } from "@/utils/aiCaption";
import { readSensitiveLevel, sensitivityCeiling, syncSensitiveLevelFromAccount, withSensitivityLimit, SENSITIVITY_LABELS, type Sensitivity } from "@/features/settings/sensitiveContent";
import { readContentPrefs, saveContentPrefs } from "@/components/SettingsExtras";
import { generateCaptions, normalizeCaptions, type Caption } from "@/features/reels/captions";
import VideoDub from "@/features/i18n/VideoDub";
import { getVideoLanguage } from "@/features/i18n/appLanguage";
import { languageByCode } from "@/features/i18n/languages";
import ReelAurora from "@/features/reels/ReelAurora";
import VeriPulseLabel from "@/components/VeriPulseLabel";
import { checkAndSaveAiFor } from "@/lib/veripulse/check";
import { UPLOAD_CACHE, INLINE_VIDEO_ATTRS, validateVideoFile, checkUploadable } from "@/utils/media";

const REEL_BATCH_SIZE = 20;
const REEL_AFFINITY_KEY = "primegram:reelCreatorAffinity";
const REEL_MODE_KEY = "primegram:reelsMode";
const SPEEDS = [0.5, 1, 1.5, 2] as const;
type ReelsMode = "for_you" | "following";

const readCreatorAffinity = (): Record<string, number> => {
  try {
    const value = JSON.parse(localStorage.getItem(REEL_AFFINITY_KEY) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
};

const shuffleReels = <T,>(items: T[]): T[] => {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

const ReelsPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canSub = useCanPostForSubscribers(user?.id);
  const userIdRef = useRef<string | undefined>(user?.id);
  userIdRef.current = user?.id;
  const [mode, setModeState] = useState<ReelsMode>(() => (localStorage.getItem(REEL_MODE_KEY) === "following" ? "following" : "for_you"));
  const modeRef = useRef(mode);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [requestedIds, setRequestedIds] = useState<Set<string>>(new Set());
  const [speed, setSpeed] = useState(1);
  const [fast, setFast] = useState(false);
  const hold = useRef<{ timer: number | null; fired: boolean }>({ timer: null, fired: false });
  const [creating, setCreating] = useState(() => new URLSearchParams(window.location.search).get("new") === "1");
  const [caption, setCaption] = useState("");
  const [musicTitle, setMusicTitle] = useState("");
  const [reelTrack, setReelTrack] = useState<PickedTrack | null>(null);
  const [reelClip, setReelClip] = useState({ start: 0, len: 30 });
  const [reelPicker, setReelPicker] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [opts, setOpts] = useState(() => { const p = readContentPrefs(); return { allow_comments: p.reelDefaultComments, allow_download: p.reelDefaultDownload, allow_remix: p.reelDefaultRemix, hide_likes: false, visibility: "public" as "public" | "followers" | "subscribers", sensitivity: 0 as Sensitivity, is_trial: false }; });
  const [voice, setVoice] = useState<Voiceover | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [remixSource, setRemixSource] = useState<RemixSource | null>(null);
  const [remixDraft, setRemixDraft] = useState<{ id: string; mode: RemixMode; username: string } | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [heartBurst, setHeartBurst] = useState<{ id: string; k: number } | null>(null);
  const lastTap = useRef<{ t: number; id: string }>({ t: 0, id: "" });
  const [, bumpPrefs] = useState(0);
  useEffect(() => { const f = () => bumpPrefs(n => n + 1); window.addEventListener("primegram:content-prefs", f); return () => window.removeEventListener("primegram:content-prefs", f); }, []);
  const prefs = readContentPrefs();
  // Auto captions: speech in the chosen video becomes subtitle lines the creator can edit before posting.
  const [autoCaptions, setAutoCaptions] = useState(true);
  const [captionLines, setCaptionLines] = useState<Caption[]>([]);
  const [captionState, setCaptionState] = useState<"idle" | "working" | "none" | "failed">("idle");
  const captionRun = useRef(0);
  const runCaptions = useCallback(async (file: File) => {
    const run = ++captionRun.current;
    setCaptionState("working"); setCaptionLines([]);
    const res = await generateCaptions(file);
    if (run !== captionRun.current) return;
    setCaptionLines(res.captions);
    setCaptionState(res.captions.length ? "idle" : res.reason === "failed" ? "failed" : "none");
  }, []);
  const [videoPreview, setVideoPreview] = useState<string | null>(null);
  const [reelFilter, setReelFilter] = useState("none");
  const [reelThumb, setReelThumb] = useState<string | null>(null);
  useEffect(() => {
    if (!videoFile) { captionRun.current++; setCaptionLines([]); setCaptionState("idle"); return; }
    // With a voiceover, the captions come from the narration, not the video's old sound.
    if (autoCaptions) void runCaptions(voice ? new File([voice.blob], "voiceover", { type: voice.blob.type }) : videoFile);
    else { captionRun.current++; setCaptionLines([]); setCaptionState("idle"); }
  }, [videoFile, autoCaptions, runCaptions, voice]);
  useEffect(() => {
    if (!videoFile) { setReelThumb(null); return; }
    let dead = false, url: string | null = null;
    void captureVideoThumb(videoFile).then((b) => { if (b && !dead) { url = URL.createObjectURL(b); setReelThumb(url); } });
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [videoFile]);
  const [uploading, setUploading] = useState(false);
  const [reels, setReels] = useState<any[]>([]);
  const [loadingReels, setLoadingReels] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [videoBuffering, setVideoBuffering] = useState(false);
  // Reels whose picture this phone can't decode (e.g. H.265 uploads): show the cover instead of black while the sound plays.
  const [noPicture, setNoPicture] = useState<Set<string>>(() => new Set());
  const [videoPaused, setVideoPaused] = useState(true);
  const [videoError, setVideoError] = useState(false);
  const lastIndex = useRef(0);
  if (currentIndex >= 0) lastIndex.current = currentIndex;
  const anchor = currentIndex >= 0 ? currentIndex : lastIndex.current;
  const recover = useRef(false); // set when the active video stalled, so we resume it when data arrives
  const viewedReel = reels[currentIndex]?.id;
  useEffect(() => { if (!viewedReel) return; const t = window.setTimeout(() => countReelView(viewedReel), 1500); return () => window.clearTimeout(t); }, [viewedReel]);

  useEffect(() => {
    if (!viewedReel) return;
    const video = videoRefs.current.get(currentIndex);
    if (!video) return;
    setVideoBuffering(true);
    setVideoError(false);
    video.playbackRate = speed;
    void video.play().then(() => { setVideoPaused(false); setVideoBuffering(false); }).catch(() => { setVideoPaused(true); setVideoBuffering(false); });
    return () => video.pause();
  }, [currentIndex, viewedReel]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = videoRefs.current.get(currentIndex); if (v) v.playbackRate = speed; }, [speed]); // eslint-disable-line react-hooks/exhaustive-deps
  // Start muted so browsers allow scroll-triggered autoplay. Users can enable
  // sound with the volume button after playback has started.
  const { muted, toggleMuted } = useMute();
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef<Map<number, HTMLVideoElement>>(new Map());
  // Stable ref per reel for its song, so a song that plays alongside the video starts and stays in step with it.
  const reelRefObjs = useRef(new Map<number, { readonly current: HTMLVideoElement | null }>());
  const reelVideoRef = (i: number) => {
    let o = reelRefObjs.current.get(i);
    if (!o) { o = { get current() { return videoRefs.current.get(i) ?? null; } }; reelRefObjs.current.set(i, o); }
    return o;
  };
  const pageRef = useRef(0);
  const startIdRef = useRef<string | null>(new URLSearchParams(window.location.search).get("id"));
  const loadingRef = useRef(false);
  const hasMoreRef = useRef(true);
  const reelIdKey = reels.map(reel => reel.id).join(",");
  const deepLinkDone = useRef(false);

  // Deep link: /reels?r=<id> scrolls to the shared reel once loaded.
  useEffect(() => {
    if (deepLinkDone.current || reels.length === 0) return;
    const target = new URLSearchParams(window.location.search).get("r");
    if (!target) { deepLinkDone.current = true; return; }
    const idx = reels.findIndex(r => r.id === target);
    if (idx >= 0) {
      deepLinkDone.current = true;
      requestAnimationFrame(() => {
        const el = containerRef.current?.children[idx] as HTMLElement | undefined;
        el?.scrollIntoView({ block: "start" });
      });
    } else if (hasMoreRef.current && !loadingRef.current) {
      void fetchReels(false);
    }
  }, [reels]); // eslint-disable-line react-hooks/exhaustive-deps

  const seenRef = useRef<string[] | null>(null);
  const followingRef = useRef<Set<string>>(new Set());
  const genRef = useRef(0);
  const mutedRef = useRef<Set<string>>(new Set());
  const setMode = (m: ReelsMode) => {
    if (m === modeRef.current) return;
    modeRef.current = m; setModeState(m);
    try { localStorage.setItem(REEL_MODE_KEY, m); } catch { /* storage unavailable */ }
    containerRef.current?.scrollTo({ top: 0 }); setCurrentIndex(0); setReels([]);
    loadingRef.current = false; // let the new tab load even if the old one is still fetching
    void fetchReels(true);
  };
  const refreshReels = () => { containerRef.current?.scrollTo({ top: 0 }); setCurrentIndex(0); void fetchReels(true); toast.success("Fresh reels for you"); };
  const fetchReels = useCallback(async (reset = false) => {
    if (loadingRef.current || (!reset && !hasMoreRef.current)) return;
    loadingRef.current = true;
    setLoadingReels(reset);
    setLoadingMore(!reset);
    if (reset) {
      pageRef.current = 0;
      hasMoreRef.current = true;
      setHasMore(true);
    }
    const page = reset ? 0 : pageRef.current;
    const myGen = reset ? ++genRef.current : genRef.current;
    try {
      // Unwatched reels come first. The watched list is read once per refresh so paging order stays stable while you scroll.
      const me = userIdRef.current;
      const level = me ? await syncSensitiveLevelFromAccount(me) : readSensitiveLevel();
      if (reset && me) {
        const [{ data: f }, req, muted] = await Promise.all([
          supabase.from("follows").select("following_id").eq("follower_id", me).limit(2000),
          getRequestedIds(me).catch(() => new Set<string>()),
          listIds(me, "user_mutes").catch(() => new Set<string>()),
        ]);
        followingRef.current = new Set((f ?? []).map(r => r.following_id));
        mutedRef.current = muted;
        setFollowingIds(followingRef.current); setRequestedIds(req);
      }
      let data: unknown[] | null = null; let error: unknown = null;
      const range = [page * REEL_BATCH_SIZE, page * REEL_BATCH_SIZE + REEL_BATCH_SIZE - 1] as const;
      if (modeRef.current === "following") {
        // Following: newest reels from the people you follow.
        const ids = [...followingRef.current];
        ({ data, error } = ids.length
          ? await supabase.from("reels").select("*").in("user_id", ids).order("created_at", { ascending: false }).range(range[0], range[1])
          : { data: [], error: null });
      } else {
        if (reset || !seenRef.current) {
          const { data: seen } = await (supabase.rpc as any)("my_seen_reel_ids"); // eslint-disable-line @typescript-eslint/no-explicit-any
          seenRef.current = Array.isArray(seen) ? (seen as string[]) : [];
        }
        ({ data, error } = await (supabase.rpc as any)("reels_feed", { _seen: seenRef.current, _limit: REEL_BATCH_SIZE, _offset: page * REEL_BATCH_SIZE })); // eslint-disable-line @typescript-eslint/no-explicit-any
        if (error) { // feed function unavailable: fall back to plain newest-first
          ({ data, error } = await withSensitivityLimit(supabase.from("reels").select("*"), level).order("created_at", { ascending: false }).range(range[0], range[1]));
        }
      }
      if (error) throw error;
      // Reels the user marked "Not interested" stay out of the feed (stored on this device).
      let hidden: Record<string, string> = {};
      try { hidden = JSON.parse(localStorage.getItem("primegram:reelFeedback") || "{}"); } catch { /* storage unavailable */ }
      const rawBatch = await dropDeadMedia((data ?? []) as Tables<"reels">[], r => [r.video_url]);
      const blockedIds = await getBlockedIds();
      // Recommended reels respect Sensitive Content Control on every path (the feed function, not only its fallback). Reels from people you follow are left alone.
      const ceiling = sensitivityCeiling(level);
      const batch = rawBatch.filter(r => hidden[r.id] !== "not_interested" && !blockedIds.has(r.user_id) && !mutedRef.current.has(r.user_id)
        && (modeRef.current === "following" || ((r as { sensitivity?: number | null }).sensitivity ?? 0) <= ceiling));
      const userIds = [...new Set(batch.flatMap(reel => [reel.user_id, (reel as { remix_credit_user?: string | null }).remix_credit_user ?? ""]).filter(Boolean))];
      const { data: profiles, error: profileError } = userIds.length
        ? await supabase.from("profiles").select("user_id, username, display_name, avatar_url, is_verified, is_official, badge, premium_tier, premium_until").in("user_id", userIds)
        : { data: [], error: null };
      if (profileError) throw profileError;
      const profileMap = new Map((profiles ?? []).map(profile => [profile.user_id, profile] as const));
      const affinity = readCreatorAffinity();
      const withProfiles = batch.map(reel => ({ ...reel, profile: profileMap.get(reel.user_id) ?? null, remix_credit_name: profileMap.get((reel as { remix_credit_user?: string | null }).remix_credit_user ?? "")?.username ?? null }));
      const mapped = modeRef.current === "following" ? withProfiles
        : shuffleReels(withProfiles).sort((a, b) => (affinity[b.user_id] ?? 0) - (affinity[a.user_id] ?? 0));
      let list = mapped;
      // Opened from Trending (or a link) with ?id=: start on exactly that reel.
      if (reset && startIdRef.current) {
        const wanted = startIdRef.current; startIdRef.current = null;
        const found = mapped.find(r => r.id === wanted);
        let target: typeof mapped[number] | null = found ?? null;
        if (!target) {
          const { data: one } = await supabase.from("reels").select("*").eq("id", wanted).maybeSingle();
          if (one && !blockedIds.has(one.user_id)) {
            const { data: pr } = await supabase.from("profiles").select("user_id, username, display_name, avatar_url, is_verified, is_official, badge, premium_tier, premium_until").eq("user_id", one.user_id).maybeSingle();
            target = { ...(one as Tables<"reels">), profile: pr ?? null } as typeof mapped[number];
          }
        }
        if (target) list = [target, ...mapped.filter(r => r.id !== wanted)];
      }
      if (myGen !== genRef.current) return; // a newer refresh (e.g. switching tabs) replaced this one
      setReels(current => reset ? list : [...current, ...list]);
      pageRef.current = page + 1;
      hasMoreRef.current = rawBatch.length === REEL_BATCH_SIZE;
      setHasMore(hasMoreRef.current);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't load reels");
    } finally {
      loadingRef.current = false;
      setLoadingReels(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => { void fetchReels(true); }, [fetchReels]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || reels.length === 0) return;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        const index = Number(entry.target.getAttribute("data-index"));
        if (entry.isIntersecting && entry.intersectionRatio >= 0.7) {
          setCurrentIndex(index);
          if (hasMoreRef.current && index >= reels.length - 5) void fetchReels();
        } else {
          videoRefs.current.get(index)?.pause();
          setCurrentIndex(current => current === index ? -1 : current);
        }
      });
    }, { root: container, threshold: 0.7 });
    container.querySelectorAll("[data-index]").forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [fetchReels, hasMore, reels]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const problem = file ? validateVideoFile(file) : "Please select a video file";
    if (file && !problem) {
      setVideoFile(file);
      setVideoPreview(URL.createObjectURL(file));
      setVoice(null);
    } else {
      toast.error(problem ?? "Please select a video file");
    }
  };

  const handleCreateReel = () => {
    if (!user || !videoFile) { toast.error("Select a video"); return; }
    const snap = { file: videoFile, filter: reelFilter, caption, musicTitle: reelTrack?.title ?? musicTitle, track: reelTrack, clip: reelClip, opts, uid: user.id, remix: remixDraft, captions: autoCaptions ? normalizeCaptions(captionLines) : [], voice };
    setVoice(null);
    setRemixDraft(null);
    setCreating(false); setCaption(""); setMusicTitle(""); setReelTrack(null); setReelClip({ start: 0, len: 30 }); setVideoFile(null); setVideoPreview(null); setSuggestions([]); setReelFilter("none");
    const original = snap.file; // VeriPulse reads AI-tool tags from the untouched file
    runInBackground("Uploading your reel", async (progress) => {
      let songBaked = false;
      if (snap.voice) {
        progress("Adding your voiceover…");
        const voiceUrl = URL.createObjectURL(snap.voice.blob);
        try {
          const withVoice = await bakeMusic(snap.file, "video", voiceMix(snap.voice, voiceUrl), (p) => progress(`Adding your voiceover… ${p}%`), { css: snap.filter });
          if (!withVoice) throw new Error("Couldn't add your voiceover on this device. Your reel was not posted.");
          snap.file = withVoice; snap.filter = "none";
        } finally { URL.revokeObjectURL(voiceUrl); }
      }
      if (snap.track?.streamUrl) {
        progress("Adding your song…");
        const withSong = await bakeMusic(snap.file, "video", { url: snap.track.streamUrl, start: snap.clip.start, len: snap.clip.len }, (p) => progress(`Adding your song… ${p}%`), { css: snap.filter });
        if (withSong) { snap.file = withSong; snap.filter = "none"; songBaked = true; }
      }
      if (snap.filter !== "none") { progress("Applying filter…"); snap.file = await bakeVideoFilter(snap.file, snap.filter, (p) => progress(`Applying filter… ${p}%`)); }
      progress("Optimizing video…"); snap.file = await compressVideo(snap.file, (p) => progress(`Optimizing video… ${p}%`));
      const verdict = await checkUploadable(snap.file);
      if (verdict.error) throw new Error(verdict.error);
      if (verdict.warn) toast.info(verdict.warn);
      progress("Preparing cover…");
      const thumbnail_url = await uploadVideoCover(snap.uid, snap.file);
      progress("Uploading reel…");
      const ext = snap.file.name.split(".").pop();
      const path = `${snap.uid}/reel_${Date.now()}.${ext}`;
      const { error: uploadErr } = await mediaStorage.upload(path, snap.file, { cacheControl: UPLOAD_CACHE, onProgress: progress, compressed: true });
      if (uploadErr) throw uploadErr;
      const { data: { publicUrl } } = mediaStorage.getPublicUrl(path);
      const { error } = await supabase.from("reels").insert({ user_id: snap.uid, caption: snap.caption || null, music_title: snap.musicTitle || null, music_artist: snap.track?.artist ?? null, music_art_url: snap.track?.artUrl ?? null, music_url: songBaked ? markBaked(snap.track?.streamUrl) : snap.track?.streamUrl ?? null, ...(snap.track ? { music_start: snap.clip.start, music_len: snap.clip.len } : {}), video_url: publicUrl, thumbnail_url, ...snap.opts, ...(snap.remix ? { remix_of: snap.remix.id, remix_mode: snap.remix.mode } : {}), ...(snap.captions.length ? { captions: snap.captions } : {}) } as any);
      if (error) throw error;
      checkAndSaveAiFor("reel", snap.uid, publicUrl, [original]);
    }, () => { void fetchReels(true); });
    toast.info("Uploading in the background — keep browsing");
  };

  const downloadReel = (reel: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!reel.allow_download && reel.user_id !== user?.id) { toast.error("The creator turned off downloads"); return; }
    // The original file is saved as-is. "Downloading…" shows briefly, then the save finishes in the background.
    runDownload(() => downloadMedia(reel.video_url, "video", `primegram-reel-${reel.id.slice(0, 8)}`), "Couldn't download this reel");
  };

  const [reportReelId, setReportReelId] = useState<string | undefined>();
  const reportReel = (reel: any) => { if (user) setReportReelId(reel.id); };
  // Admins moderate reels in place: remove a reel or open its creator's admin tools.
  const { isModerator } = useRoles();
  const [adminUser, setAdminUser] = useState<string | null>(null);
  const adminRemoveReel = async (reel: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!window.confirm("Remove this reel? This can't be undone.")) return;
    try { await deleteContent("reels", reel.id); setReels(prev => prev.filter(r => r.id !== reel.id)); toast.success("Reel removed"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't remove the reel"); }
  };

  const deleteReel = async (reel: any) => {
    if (!user || reel.user_id !== user.id) return;
    if (!window.confirm("Delete this reel? This can't be undone.")) return;
    const { error } = await supabase.from("reels").delete().eq("id", reel.id).eq("user_id", user.id);
    if (error) { toast.error("Couldn't delete the reel"); return; }
    setReels(prev => prev.filter(r => r.id !== reel.id));
    toast.success("Reel deleted");
  };

  // Shake the phone to report the reel on screen.
  useEffect(() => {
    if (!prefs.shakeToReport) return;
    let last = 0, lastReport = 0;
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity; if (!a) return;
      const force = Math.abs(a.x ?? 0) + Math.abs(a.y ?? 0) + Math.abs(a.z ?? 0);
      const now = Date.now();
      if (force > 38 && now - last > 400) {
        last = now;
        const reel = reels[currentIndex];
        if (reel && reel.user_id !== user?.id && now - lastReport > 8000) { lastReport = Date.now(); reportReel(reel); }
        else lastReport = Date.now();
      }
    };
    window.addEventListener("devicemotion", onMotion);
    return () => window.removeEventListener("devicemotion", onMotion);
  }, [reels, currentIndex, prefs.shakeToReport, user]); // eslint-disable-line react-hooks/exhaustive-deps

  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [openComments, setOpenComments] = useState<string | null>(null);
  const [comments, setComments] = useState<any[]>([]);
  const [newComment, setNewComment] = useState("");
  const [auroraReel, setAuroraReel] = useState<{ reel: (typeof reels)[number]; index: number } | null>(null);

  // Only look up reels we haven't looked up yet: scrolling used to re-query every loaded reel on each new batch.
  const statsDone = useRef<{ uid: string; ids: Set<string> }>({ uid: "", ids: new Set() });
  useEffect(() => {
    if (!user || !reelIdKey) return;
    if (statsDone.current.uid !== user.id) statsDone.current = { uid: user.id, ids: new Set() };
    const done = statsDone.current.ids;
    const reelIds = reelIdKey.split(",").filter(id => !done.has(id));
    if (!reelIds.length) return;
    reelIds.forEach(id => done.add(id));
    const union = <T,>(prev: Set<T>, add: Iterable<T>) => { const n = new Set(prev); for (const v of add) n.add(v); return n; };
    supabase.from("reel_likes").select("reel_id").eq("user_id", user.id).in("reel_id", reelIds)
      .then(({ data }) => setLiked(prev => union(prev, (data || []).map(d => d.reel_id))));
    supabase.from("reel_comments").select("reel_id").in("reel_id", reelIds).then(({ data }) => {
      const c: Record<string, number> = {};
      (data || []).forEach(d => { c[d.reel_id] = (c[d.reel_id] || 0) + 1; });
      setCommentCounts(prev => ({ ...prev, ...Object.fromEntries(reelIds.map(id => [id, c[id] || 0])) }));
    });
    const q = (name: string) => (supabase.from as unknown as (t: string) => any)(name); // eslint-disable-line @typescript-eslint/no-explicit-any
    void q("reel_saves").select("reel_id").eq("user_id", user.id).in("reel_id", reelIds).then(({ data }: { data: { reel_id: string }[] | null }) => setSaved(prev => union(prev, (data || []).map(d => d.reel_id))));
    void q("reel_reposts").select("reel_id, user_id").in("reel_id", reelIds).then(({ data }: { data: { reel_id: string; user_id: string }[] | null }) => {
      const c: Record<string, number> = {}; const mine = new Set<string>();
      (data || []).forEach(d => { c[d.reel_id] = (c[d.reel_id] || 0) + 1; if (d.user_id === user.id) mine.add(d.reel_id); });
      setRepostCounts(prev => ({ ...prev, ...Object.fromEntries(reelIds.map(id => [id, c[id] || 0])) }));
      setReposted(prev => union(prev, mine));
    });
  }, [user, reelIdKey]);

  const toggleLike = async (id: string) => {
    if (!user) { toast.error("Sign in to like"); return; }
    const isLiked = liked.has(id);
    setLiked(prev => {
      const next = new Set(prev);
      if (isLiked) next.delete(id);
      else next.add(id);
      return next;
    });
    setReels(prev => prev.map(r => r.id === id ? { ...r, likes_count: Math.max(0, r.likes_count + (isLiked ? -1 : 1)) } : r));
    const { error } = isLiked
      ? await supabase.from("reel_likes").delete().eq("reel_id", id).eq("user_id", user.id)
      : await supabase.from("reel_likes").insert({ reel_id: id, user_id: user.id });
    if (error) toast.error("Couldn't update like");
  };

  const loadComments = async (id: string) => {
    setOpenComments(id);
    const { data } = await supabase.from("reel_comments").select("*").eq("reel_id", id).order("created_at", { ascending: true }).limit(500);
    const blockedC = await getBlockedIds();
    const visible = (data || []).filter(c => !blockedC.has(c.user_id));
    const uids = [...new Set(visible.map(c => c.user_id))];
    const { data: profs } = uids.length ? await supabase.from("profiles").select("user_id, username, display_name").in("user_id", uids) : { data: [] as any[] };
    const pm = new Map((profs || []).map(p => [p.user_id, p]));
    setComments(visible.map(c => ({ ...c, profile: pm.get(c.user_id) })));
  };

  const deleteComment = async (c: { id: string; reel_id: string }) => {
    if (!user) return;
    const { error } = await supabase.from("reel_comments").delete().eq("id", c.id).eq("user_id", user.id);
    if (error) { toast.error("Couldn't delete comment"); return; }
    setComments(prev => prev.filter(x => x.id !== c.id));
    setCommentCounts(cc => ({ ...cc, [c.reel_id]: Math.max(0, (cc[c.reel_id] || 1) - 1) }));
  };
  const commentInput = useRef<HTMLInputElement>(null);
  const postComment = async () => {
    if (!user || !openComments || !newComment.trim()) return;
    const { error } = await supabase.from("reel_comments").insert({ reel_id: openComments, user_id: user.id, content: newComment.trim() });
    if (error) { toast.error("Couldn't post comment"); return; }
    setNewComment("");
    setCommentCounts(c => ({ ...c, [openComments]: (c[openComments] || 0) + 1 }));
    loadComments(openComments);
  };

  const toggleReelPlayback = (index: number) => {
    const video = videoRefs.current.get(index);
    if (!video) return;
    if (video.paused) {
      setVideoBuffering(true);
      setVideoError(false);
      void video.play().then(() => { setVideoPaused(false); setVideoBuffering(false); }).catch(() => { setVideoPaused(true); setVideoBuffering(false); });
    } else {
      video.pause();
      setVideoPaused(true);
    }
  };


  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [reposted, setReposted] = useState<Set<string>>(new Set());
  const [repostCounts, setRepostCounts] = useState<Record<string, number>>({});
  const [menuReel, setMenuReel] = useState<any | null>(null);
  const tbl = (name: string) => (supabase.from as unknown as (t: string) => any)(name); // eslint-disable-line @typescript-eslint/no-explicit-any
  const toggleSave = async (id: string) => {
    if (!user) { toast.error("Sign in to save"); return; }
    const on = saved.has(id);
    setSaved(prev => { const n = new Set(prev); if (on) n.delete(id); else n.add(id); return n; });
    const { error } = on ? await tbl("reel_saves").delete().eq("reel_id", id).eq("user_id", user.id) : await tbl("reel_saves").insert({ reel_id: id, user_id: user.id });
    if (error) { toast.error("Couldn't update saved"); return; }
    toast.success(on ? "Removed from saved" : "Saved. Find it in your profile's saved tab");
  };
  const toggleRepost = async (reel: any) => {
    if (!user) { toast.error("Sign in to repost"); return; }
    if (reel.user_id === user.id) { toast.info("That's your own reel"); return; }
    const on = reposted.has(reel.id);
    setReposted(prev => { const n = new Set(prev); if (on) n.delete(reel.id); else n.add(reel.id); return n; });
    setRepostCounts(c => ({ ...c, [reel.id]: Math.max(0, (c[reel.id] || 0) + (on ? -1 : 1)) }));
    const { error } = on ? await tbl("reel_reposts").delete().eq("reel_id", reel.id).eq("user_id", user.id) : await tbl("reel_reposts").insert({ reel_id: reel.id, user_id: user.id });
    if (error) { toast.error("Couldn't repost"); return; }
    toast.success(on ? "Repost removed" : "Reposted to your profile");
  };
  const reelFeedback = (reel: any, kind: "interested" | "not_interested") => {
    try {
      const k = "primegram:reelFeedback"; const cur = JSON.parse(localStorage.getItem(k) || "{}");
      cur[reel.id] = kind; localStorage.setItem(k, JSON.stringify(cur));
      const affinity = readCreatorAffinity();
      affinity[reel.user_id] = Math.max(-5, Math.min(5, (affinity[reel.user_id] ?? 0) + (kind === "interested" ? 1 : -1)));
      localStorage.setItem(REEL_AFFINITY_KEY, JSON.stringify(affinity));
    } catch { /* storage unavailable */ }
    trackEvent(`reel_${kind}`);
    setMenuReel(null);
    if (kind === "not_interested") { setReels(prev => prev.filter(r => r.id !== reel.id)); toast.success("Got it. You'll see fewer reels like this"); }
    else toast.success("Great, we'll show you more like this");
  };

  type ReelItem = (typeof reels)[number];
  // Voice translation: once on, every reel you scroll to is spoken in your video language until you turn it off.
  const [dubOn, setDubOn] = useState(false);
  const dubLang = getVideoLanguage();
  const toggleDub = () => setDubOn((on) => {
    if (!on) toast.info(`Playing reels in ${languageByCode(dubLang)?.native ?? dubLang}. Change it in Settings > Language.`);
    return !on;
  });
  const railBtn = "depth-press flex flex-col items-center gap-0.5";
  const railIcon = "reel-glass flex h-9 w-9 items-center justify-center rounded-full";
  const railCount = "text-[10px] font-semibold text-white drop-shadow";
  const [tipReel, setTipReel] = useState<ReelItem | null>(null);
  const pickAudio = (reel: ReelItem) => {
    setReelTrack({ title: reel.music_title, artist: reel.music_artist || "", artUrl: reel.music_art_url, streamUrl: songUrl(reel.music_url) });
    setMusicTitle(reel.music_title); setReelClip({ start: reel.music_start ?? 0, len: reel.music_len ?? 30 });
    setCreating(true);
    toast.success(`Using "${reel.music_title}". Pick a video to go with it`);
  };
  const copyLink = async (reel: ReelItem) => {
    const link = `${window.location.origin}/reels?r=${reel.id}`;
    try { await navigator.clipboard.writeText(link); toast.success("Link copied"); } catch { toast.error("Couldn't copy the link"); }
  };
  const updateOwnReel = async (reel: ReelItem, patch: Record<string, unknown>, done: string) => {
    if (!user || reel.user_id !== user.id) return;
    const { error } = await supabase.from("reels").update(patch as never).eq("id", reel.id).eq("user_id", user.id);
    if (error) { toast.error("Couldn't update the reel"); return; }
    setReels(prev => prev.map(r => r.id === reel.id ? { ...r, ...patch } : r));
    toast.success(done);
  };
  const editCaption = (reel: ReelItem) => {
    const next = window.prompt("Edit caption", reel.caption ?? "");
    if (next === null) return;
    void updateOwnReel(reel, { caption: next.trim() || null }, "Caption updated");
  };
  const [shareReelTarget, setShareReelTarget] = useState<any | null>(null);
  const shareReel = (reel: any) => { setShareReelTarget(reel); };
  return (
    <div className="min-h-screen overflow-hidden bg-[#080b14] text-white [background-image:radial-gradient(ellipse_at_24%_16%,rgba(168,85,247,.2),transparent_35%),radial-gradient(ellipse_at_88%_22%,rgba(34,211,238,.18),transparent_33%),radial-gradient(ellipse_at_73%_88%,rgba(212,175,55,.16),transparent_36%)]">
      {voiceOpen && videoFile && <VoiceoverRecorder file={videoFile} onClose={() => setVoiceOpen(false)} onDone={(v) => { setVoice(v); setVoiceOpen(false); toast.success("Voiceover added"); }} />}
      {remixSource && (
        <RemixRecorder source={remixSource} onClose={() => setRemixSource(null)} onDone={(file, mode) => {
          const src = remixSource; setRemixSource(null);
          setVoice(null); setVideoFile(file); setVideoPreview(URL.createObjectURL(file)); setRemixDraft({ id: src.id, mode, username: src.username });
          setCreating(true);
          toast.success("Remix recorded. Add a caption, then post it");
        }} />
      )}
      <ReportDialog open={!!reportReelId} onClose={() => setReportReelId(undefined)} targetType="reel" targetId={reportReelId} />

      {menuReel && createPortal(
        <div className="fixed inset-0 z-[95] flex items-end lg-scrim" onClick={() => setMenuReel(null)}>
          <div onClick={e => e.stopPropagation()} className="max-h-[85vh] w-full overflow-y-auto rounded-t-3xl border-t border-white/10 bg-[#11131c] p-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-white">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/20" />
            <div className="mb-1 flex items-center gap-2 px-4 py-2 text-sm font-semibold"><Gauge className="h-5 w-5" />Speed
              <div className="ml-auto flex gap-1">{SPEEDS.map(v => (
                <button key={v} onClick={() => setSpeed(v)} aria-pressed={speed === v} className={`rounded-full px-2.5 py-1 text-xs ${speed === v ? "bg-white text-black" : "bg-white/10"}`}>{v}x</button>
              ))}</div>
            </div>
            {([
              { k: "aurora", icon: Sparkles, label: "Ask Aurora about this reel", run: () => { const r = menuReel; setMenuReel(null); const idx = reels.findIndex(x => x.id === r.id); setAuroraReel({ reel: r, index: idx }); } },
              ...(menuReel.user_id !== user?.id && !isPlayBuild() ? [{ k: "tip", icon: HandCoins, label: `Tip ${menuReel.profile?.username || menuReel.profile?.display_name || "creator"}`, run: () => { const r = menuReel; setMenuReel(null); if (!user) { toast.error("Sign in to tip creators"); return; } setTipReel(r); } }] : []),
              ...(canRemixReel(menuReel as never, user?.id) ? [{ k: "remix", icon: Repeat, label: "Remix this reel", run: () => { const r = menuReel; setMenuReel(null); if (!user) { toast.error("Sign in to remix"); return; } setRemixSource({ id: r.id, video_url: r.video_url as string, username: r.profile?.username || r.profile?.display_name || "creator" }); } }] : []),
              ...(Array.isArray(menuReel.captions) && menuReel.captions.length ? [{ k: "cc", icon: Captions, label: prefs.reelCaptions ? "Turn captions off" : "Turn captions on", run: () => { setMenuReel(null); saveContentPrefs({ reelCaptions: !prefs.reelCaptions }, user?.id); toast.success(prefs.reelCaptions ? "Captions are off" : "Captions are on"); } }] : []),
              { k: "link", icon: Link2, label: "Copy link", run: () => { const r = menuReel; setMenuReel(null); void copyLink(r); } },
              ...(menuReel.music_title ? [{ k: "audio", icon: Music2, label: "Use this audio", run: () => { const r = menuReel; setMenuReel(null); pickAudio(r); } }] : []),
              { k: "about", icon: UserRound, label: "About this account", run: () => { const r = menuReel; setMenuReel(null); navigate(`/profile/${r.user_id}`); } },
              ...(menuReel.user_id === user?.id ? [
                ...(menuReel.is_trial ? [{ k: "sharetrial", icon: Users, label: "Share with followers", run: () => { const r = menuReel; setMenuReel(null); void updateOwnReel(r, { is_trial: false }, "Shared with your followers"); } }] : []),
                { k: "remixoff", icon: Columns2, label: menuReel.allow_remix === false ? "Turn on Remix" : "Turn off Remix", run: () => { const r = menuReel; setMenuReel(null); void updateOwnReel(r, { allow_remix: r.allow_remix === false }, r.allow_remix === false ? "Remix is on for this reel" : "Remix is off for this reel"); } },
                { k: "edit", icon: Pencil, label: "Edit caption", run: () => { const r = menuReel; setMenuReel(null); editCaption(r); } },
                { k: "likes", icon: HeartOff, label: menuReel.hide_likes ? "Show like count" : "Hide like count", run: () => { const r = menuReel; setMenuReel(null); void updateOwnReel(r, { hide_likes: !r.hide_likes }, r.hide_likes ? "Like count shown" : "Like count hidden"); } },
                { k: "cmts", icon: MessageCircleOff, label: menuReel.allow_comments === false ? "Turn on commenting" : "Turn off commenting", run: () => { const r = menuReel; setMenuReel(null); void updateOwnReel(r, { allow_comments: r.allow_comments === false }, r.allow_comments === false ? "Commenting turned on" : "Commenting turned off"); } },
              ] : []),
              ...(menuReel.user_id !== user?.id ? [
                { k: "int", icon: ThumbsUp, label: "Interested", run: () => reelFeedback(menuReel, "interested") },
                { k: "not", icon: ThumbsDown, label: "Not interested", run: () => reelFeedback(menuReel, "not_interested") },
              ] : []),
              ...((menuReel.allow_download !== false || menuReel.user_id === user?.id) ? [{ k: "dl", icon: Download, label: "Download", run: () => { setMenuReel(null); void downloadReel(menuReel); } }] : []),
              ...(menuReel.user_id === user?.id
                ? [{ k: "del", icon: Trash2, label: "Delete reel", danger: true, run: () => { const r = menuReel; setMenuReel(null); void deleteReel(r); } }]
                : [{ k: "rep", icon: Flag, label: "Report", danger: true, run: () => { const r = menuReel; setMenuReel(null); reportReel(r); } }]),
              ...(isModerator && menuReel.user_id !== user?.id ? [
                { k: "adm", icon: Shield, label: `Admin: manage ${menuReel.profile?.username || "creator"}`, danger: true, run: () => { const r = menuReel; setMenuReel(null); setAdminUser(r.user_id); } },
                { k: "admdel", icon: Trash2, label: "Admin: remove reel", danger: true, run: () => { const r = menuReel; setMenuReel(null); void adminRemoveReel(r); } },
              ] : []),
            ] as { k: string; icon: typeof Flag; label: string; danger?: boolean; run: () => void }[]).map(o => (
              <button key={o.k} onClick={o.run} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-semibold active:bg-white/10 ${o.danger ? "text-red-300" : ""}`}><o.icon className="h-5 w-5" />{o.label}</button>
            ))}
            <button onClick={() => setMenuReel(null)} className="mt-1 w-full rounded-xl bg-white/10 py-3 text-sm font-semibold">Cancel</button>
          </div>
        </div>, document.body)}
      {adminUser && <AdminUserSheet userId={adminUser} onClose={() => setAdminUser(null)} />}
      {/* Header */}
      <div className="fixed top-0 left-0 right-0 z-50 safe-area-top">
        <div className="flex items-center justify-between px-5 py-4">
          <button onClick={() => navigate("/")} className="depth-press reel-glass w-9 h-9 rounded-full flex items-center justify-center">
            <ArrowLeft className="w-5 h-5 text-white" />
          </button>
          <div role="tablist" aria-label="Reels feed" className="flex items-center gap-4 text-base font-bold">
            {(["for_you", "following"] as const).map(m => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={`depth-press drop-shadow ${mode === m ? "text-white" : "text-white/50"}`}>{m === "for_you" ? "Reels" : "Following"}</button>
            ))}
          </div>
          <div className="flex items-center gap-2">
          <button onClick={refreshReels} aria-label="Refresh reels" className="depth-press reel-glass flex h-9 w-9 items-center justify-center rounded-full text-white"><RefreshCw className="h-4 w-4" /></button>
          <button onClick={() => setCreating(true)} aria-label="Create reel" className="depth-press flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white">
            <Plus className="w-5 h-5" />
          </button>
          </div>
        </div>
      </div>

      {reels.length === 0 && loadingReels ? (
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-white" />
        </div>
      ) : reels.length === 0 ? (
        <div className="flex flex-col items-center justify-center min-h-screen text-center px-6">
          <div className="w-20 h-20 rounded-3xl bg-white/10 flex items-center justify-center mb-4">
            <Film className="w-10 h-10 text-white/50" />
          </div>
          <p className="text-white font-semibold mb-1">{mode === "following" ? "No reels from people you follow" : "No reels yet"}</p>
          <p className="text-sm text-white/50 mb-6">{mode === "following" ? "Follow more creators, or switch back to Reels." : "Create the first reel!"}</p>
          <button onClick={() => setCreating(true)} className="depth-press px-6 py-3 rounded-2xl bg-primary text-primary-foreground font-semibold text-sm">Create Reel</button>
        </div>
      ) : (
        <div ref={containerRef} className="relative h-[100dvh] snap-y snap-mandatory overflow-y-auto scrollbar-none">
          {reels.map((reel, i) => (
            <section
              key={reel.id}
              data-index={i}
              aria-label={`Reel ${i + 1}`}
              className="relative h-[100dvh] w-full snap-start snap-always overflow-hidden bg-black"
            >
              <div
                className="absolute inset-0"
                style={{ willChange: "transform", transform: "translateZ(0)" }}
                onPointerDown={() => {
                  hold.current.fired = false;
                  if (hold.current.timer) window.clearTimeout(hold.current.timer);
                  hold.current.timer = window.setTimeout(() => {
                    const v = videoRefs.current.get(i);
                    if (!v || v.paused) return;
                    hold.current.fired = true; v.playbackRate = 2; setFast(true);
                  }, 350);
                }}
                onPointerUp={() => { if (hold.current.timer) window.clearTimeout(hold.current.timer); if (hold.current.fired) { const v = videoRefs.current.get(i); if (v) v.playbackRate = speed; setFast(false); } }}
                onPointerCancel={() => { if (hold.current.timer) window.clearTimeout(hold.current.timer); if (hold.current.fired) { const v = videoRefs.current.get(i); if (v) v.playbackRate = speed; setFast(false); hold.current.fired = false; } }}
                onContextMenu={e => e.preventDefault()}
                onClick={() => {
                  if (hold.current.fired) { hold.current.fired = false; return; }
                  const now = Date.now();
                  if (prefs.doubleTapLike && lastTap.current.id === reel.id && now - lastTap.current.t < 320) {
                    lastTap.current = { t: 0, id: "" };
                    if (!liked.has(reel.id)) void toggleLike(reel.id);
                    setHeartBurst({ id: reel.id, k: now });
                    setTimeout(() => setHeartBurst(h => (h && h.k === now ? null : h)), 800);
                    return;
                  }
                  lastTap.current = { t: now, id: reel.id };
                  toggleReelPlayback(i);
                }}
              >
                {reel.thumbnail_url && Math.abs(i - anchor) <= 1 && (
                  <img src={reel.thumbnail_url} alt="" aria-hidden="true" decoding="async" className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-2xl" />
                )}
                {reel.video_url && Math.abs(i - anchor) <= 2 && (
                  <video
                    ref={el => { if (el) { videoRefs.current.set(i, el); el.volume = Math.max(0, Math.min(1, (reel as { video_volume?: number }).video_volume ?? 1)); } else videoRefs.current.delete(i); }}
                    src={i === anchor || i === anchor + 1 ? reel.video_url : undefined}
                    className={`h-full w-full bg-black object-contain ${noPicture.has(reel.id) ? "opacity-0" : ""}`}
                    loop
                    {...INLINE_VIDEO_ATTRS}
                    muted={muted}
                    poster={reel.thumbnail_url || BLANK_POSTER}
                    preload={i === anchor ? "auto" : i === anchor + 1 ? "metadata" : "none"}
                    aria-label={`Video by ${reel.profile?.display_name || "user"}; press Enter or Space to play or pause`}
                    tabIndex={0}
                    onKeyDown={event => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      event.stopPropagation();
                      toggleReelPlayback(i);
                    }}
                    onLoadedMetadata={e => { const none = e.currentTarget.videoWidth === 0; if (none !== noPicture.has(reel.id)) setNoPicture(prev => { const n = new Set(prev); if (none) n.add(reel.id); else n.delete(reel.id); return n; }); }}
                    onWaiting={e => { if (i === currentIndex && e.currentTarget.readyState < 3) { setVideoBuffering(true); recover.current = true; } }}
                    onStalled={e => { if (i === currentIndex && e.currentTarget.readyState < 3) { setVideoBuffering(true); recover.current = true; } }}
                    onTimeUpdate={e => { if (i === currentIndex && videoBuffering && e.currentTarget.readyState >= 3) setVideoBuffering(false); }}
                    onCanPlay={e => { if (i !== currentIndex) return; setVideoBuffering(false); setVideoError(false); if (recover.current) { recover.current = false; void e.currentTarget.play().catch(() => {}); } }}
                    onPlaying={() => { if (i === currentIndex) { setVideoBuffering(false); setVideoPaused(false); setVideoError(false); } }}
                    onPause={() => { if (i === currentIndex) setVideoPaused(true); }}
                    onError={() => { if (i === currentIndex) { setVideoBuffering(false); setVideoError(true); } }}
                  />
                )}
                {noPicture.has(reel.id) && reel.thumbnail_url && <img src={reel.thumbnail_url} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-contain" />}
                {Math.abs(i - anchor) > 2 && reel.video_url && (
                  <img src={reel.thumbnail_url || BLANK_POSTER} alt="" loading="lazy" decoding="async" className="h-full w-full bg-black object-contain" />
                )}
                {heartBurst?.id === reel.id && (
                  <motion.div key={heartBurst.k} initial={{ scale: 0.3, opacity: 1 }} animate={{ scale: 1.6, opacity: 0 }} transition={{ duration: 0.8 }} className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <PremiumBigHeart className="h-24 w-24" fallbackClass="fill-rose-500 text-rose-500 drop-shadow-[0_0_20px_rgba(244,63,94,.8)]" />
                  </motion.div>
                )}
                <div className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(to top, rgba(6,9,20,0.88), transparent 45%), linear-gradient(to bottom, rgba(6,9,20,0.45), transparent 18%)" }} />
                {i === currentIndex && (fast || speed !== 1) && (
                  <div className="pointer-events-none absolute left-1/2 top-[max(5rem,calc(env(safe-area-inset-top)+4.5rem))] z-20 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-xs font-bold text-white">{fast ? 2 : speed}x ▸▸</div>
                )}
                {i === currentIndex && videoBuffering && (
                  <div role="status" aria-label="Buffering video" className="absolute inset-0 z-10 flex items-center justify-center text-white">
                    <Loader2 className="size-8 animate-spin" />
                  </div>
                )}
                {i === currentIndex && videoError && (
                  <button
                    type="button"
                    onClick={event => {
                      event.stopPropagation();
                      const video = videoRefs.current.get(i);
                      if (!video) return;
                      setVideoError(false);
                      setVideoBuffering(true);
                      video.load();
                      void video.play().catch(() => { setVideoBuffering(false); setVideoError(true); });
                    }}
                    className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 text-sm font-semibold text-white"
                  >
                    Tap to retry video
                  </button>
                )}
                {i === currentIndex && videoPaused && !videoBuffering && !videoError && (
                  <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 text-white">
                    <button type="button" aria-label="Play video" onClick={event => { event.stopPropagation(); toggleReelPlayback(i); }} className="reel-glass pointer-events-auto flex size-16 items-center justify-center rounded-full">
                      <Play className="ml-1 size-7 fill-current" />
                    </button>
                    <button type="button" onClick={event => { event.stopPropagation(); toggleMuted(); }} aria-label={muted ? "Unmute videos" : "Mute videos"} className="pointer-events-auto flex items-center gap-2 rounded-full bg-black/50 px-4 py-2 text-sm font-semibold ">
                      {muted ? <><VolumeX className="size-5" />Unmute</> : <><Volume2 className="size-5" />Mute</>}
                    </button>
                  </div>
                )}
              </div>

              {/* Creator + caption, bottom-left */}
              <div className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pr-16 pt-24 transition-opacity ${fast && i === currentIndex ? "opacity-0" : ""}`}>
                <div className="pointer-events-auto flex items-center gap-2">
                  <button
                    onClick={event => { event.stopPropagation(); if (reel.profile?.user_id) navigate(`/profile/${reel.profile.user_id}`); }}
                    aria-label={`Open ${reel.profile?.display_name || "user"}'s profile`}
                    className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/30 bg-black/50 text-sm font-bold text-white"
                  >
                    {reel.profile?.avatar_url ? <img src={reel.profile.avatar_url} alt="" className="h-full w-full object-cover" loading="lazy" /> : (reel.profile?.display_name || "U")[0]}
                  </button>
                  <button onClick={event => { event.stopPropagation(); if (reel.profile?.user_id) navigate(`/profile/${reel.profile.user_id}`); }} className="min-w-0 truncate text-sm font-semibold text-white">
                    {reel.profile?.username || reel.profile?.display_name || "user"}
                  </button>
                  <VerifiedBadge isVerified={reel.profile?.is_verified} isOfficial={reel.profile?.is_official} badge={reel.profile?.badge} premiumUntil={reel.profile?.premium_until} premiumTier={reel.profile?.premium_tier} />
                  <VeriPulseLabel kind="reel" id={reel.id} onDark />
                  {user && reel.user_id !== user.id && !followingIds.has(reel.user_id) && (
                    <div onClick={e => e.stopPropagation()} className="shrink-0 [&_button]:h-7 [&_button]:rounded-lg [&_button]:border [&_button]:border-white/40 [&_button]:bg-transparent [&_button]:text-white">
                      <FollowButton
                        targetId={reel.user_id}
                        following={false}
                        requested={requestedIds.has(reel.user_id)}
                        onChange={v => setFollowingIds(prev => { const n = new Set(prev); if (v) n.add(reel.user_id); else n.delete(reel.user_id); followingRef.current = n; return n; })}
                        onRequestedChange={v => setRequestedIds(prev => { const n = new Set(prev); if (v) n.add(reel.user_id); else n.delete(reel.user_id); return n; })}
                      />
                    </div>
                  )}
                </div>
                {remixCreditLabel(reel as never, (reel as { remix_credit_name?: string | null }).remix_credit_name) && (
                  <button type="button" onClick={e => { e.stopPropagation(); const id = (reel as { remix_credit_user?: string | null }).remix_credit_user; if (id) navigate(`/profile/${id}`); }} className="pointer-events-auto mt-1 flex items-center gap-1 text-[11px] font-medium text-white/85"><Repeat className="h-3 w-3" />{remixCreditLabel(reel as never, (reel as { remix_credit_name?: string | null }).remix_credit_name)}</button>
                )}
                {reel.caption && <div className="pointer-events-auto"><ReelCaption text={reel.caption} /></div>}
                {reel.location && <p className="mt-1 flex items-center gap-1 text-[11px] text-white/75"><MapPin className="h-3 w-3" />{reel.location}</p>}
                {reel.music_title && <div className="pointer-events-auto mt-2 truncate text-xs text-white/80"><PostMusicPlayer music={{ title: reel.music_title, artist: reel.music_artist, art_url: reel.music_art_url, stream_url: reel.music_url, start: reel.music_start, len: reel.music_len, volume: (reel as { music_volume?: number }).music_volume }} videoRef={reelVideoRef(i)} /></div>}
              </div>

              {/* Action rail, right: Instagram-sized icons; Tip and Aurora live in the ⋯ menu. */}
              <div className={`absolute bottom-[max(2.25rem,calc(env(safe-area-inset-bottom)+1.25rem))] right-2 z-20 flex flex-col items-center gap-3 transition-opacity ${fast && i === currentIndex ? "opacity-0" : ""}`}>
                {reel.user_id === user?.id && reel.is_trial && <span className="reel-glass rounded-lg px-2 py-0.5 text-[10px] font-semibold text-white">Trial</span>}
                {reel.user_id === user?.id && (
                  <button onClick={(e) => { e.stopPropagation(); navigate("/profile?tab=reels"); }} className="reel-glass rounded-lg px-2 py-0.5 text-[10px] font-semibold text-white">Insights</button>
                )}
                <button onClick={(e) => { e.stopPropagation(); toggleLike(reel.id); }} className={railBtn} aria-label={liked.has(reel.id) ? "Unlike" : "Like"}>
                  <div className={railIcon}><PremiumHeart liked={liked.has(reel.id)} className="h-5 w-5" idleClass="text-white" likedClass="fill-rose-400 text-rose-400 drop-shadow-[0_0_8px_rgba(251,113,133,.9)]" /></div>
                  <span className={railCount}>{reel.hide_likes && reel.user_id !== user?.id ? "" : formatCount(reel.likes_count)}</span>
                </button>
                <button onClick={(e) => { e.stopPropagation(); if (reel.allow_comments === false) { toast.info("Comments are turned off for this reel"); return; } loadComments(reel.id); }} className={`${railBtn} ${reel.allow_comments === false ? "opacity-50" : ""}`} aria-label="Comments">
                  <div className={railIcon}><MessageCircle className="h-5 w-5 text-white" /></div>
                  <span className={railCount}>{formatCount(commentCounts[reel.id])}</span>
                </button>
                <button onClick={(e) => { e.stopPropagation(); void toggleRepost(reel); }} className={railBtn} aria-label={reposted.has(reel.id) ? "Remove repost" : "Repost"}>
                  <div className={railIcon}><Repeat2 className={`h-5 w-5 ${reposted.has(reel.id) ? "text-emerald-400" : "text-white"}`} /></div>
                  <span className={railCount}>{formatCount(repostCounts[reel.id])}</span>
                </button>
                <button onClick={(e) => { e.stopPropagation(); shareReel(reel); }} className={railBtn} aria-label="Share">
                  <div className={railIcon}><Send className="h-5 w-5 text-white" /></div>
                </button>
                <button onClick={(e) => { e.stopPropagation(); void toggleSave(reel.id); }} className={railBtn} aria-label={saved.has(reel.id) ? "Unsave" : "Save"}>
                  <div className={railIcon}><Bookmark className={`h-5 w-5 ${saved.has(reel.id) ? "fill-amber-300 text-amber-300" : "text-white"}`} /></div>
                </button>
                <button onClick={(e) => { e.stopPropagation(); toggleDub(); }} className={railBtn} aria-label={dubOn ? "Stop voice translation" : "Translate the voice"} aria-pressed={dubOn}>
                  <div className={`${railIcon} ${dubOn ? "bg-primary/80" : ""}`}><Languages className="h-5 w-5 text-white" /></div>
                </button>
                <button onClick={(e) => { e.stopPropagation(); setMenuReel(reel); }} className={railBtn} aria-label="More options">
                  <div className={railIcon}><MoreHorizontal className="h-5 w-5 text-white" /></div>
                </button>
                {reel.music_title && (
                  <button onClick={(e) => { e.stopPropagation(); pickAudio(reel); }} aria-label={`Use audio: ${reel.music_title}`} className="depth-press mt-0.5 h-8 w-8 overflow-hidden rounded-lg border-2 border-white/80 bg-black/50">
                    {reel.music_art_url
                      ? <img src={reel.music_art_url} alt="" className={`h-full w-full object-cover ${i === currentIndex && !videoPaused ? "animate-[spin_6s_linear_infinite]" : ""}`} />
                      : <Music2 className="m-auto h-4 w-4 text-white" />}
                  </button>
                )}
              </div>
              {i === currentIndex && dubOn && <VideoDub kind="reel" id={reel.id} video={videoRefs.current.get(i) ?? null} lang={dubLang} onOff={() => setDubOn(false)} />}
              {i === currentIndex && !dubOn && prefs.reelCaptions && Array.isArray(reel.captions) && reel.captions.length > 0 && <ReelSubtitles video={videoRefs.current.get(i) ?? null} captions={normalizeCaptions(reel.captions)} />}
              {i === currentIndex && <ReelProgress video={videoRefs.current.get(i) ?? null} />}
            </section>
          ))}
          {loadingMore && (
            <div className="pointer-events-none absolute bottom-20 left-0 right-0 z-20 flex justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-white" />
            </div>
          )}
        </div>
      )}

      {/* Create modal */}
      <AnimatePresence>
        {creating && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[70] bg-background flex flex-col">
            <div className="liquid-glass-elevated safe-area-top">
              <div className="flex items-center gap-3 px-5 py-4 relative z-10">
                <button onClick={() => { setCreating(false); setVideoFile(null); setVideoPreview(null); setRemixDraft(null); setVoice(null); }} className="depth-press"><X className="w-5 h-5 text-foreground" /></button>
                <span className="text-headline text-foreground text-base flex-1">New Reel</span>
                <button onClick={handleCreateReel} disabled={uploading || !videoFile} className="depth-press px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50">
                  Post
                </button>
              </div>
            </div>
            <div className="flex-1 p-5 space-y-4 overflow-y-auto">
              <div className="liquid-glass rounded-2xl p-6 relative z-10">
                <input ref={fileRef} type="file" accept="video/*" className="hidden" onChange={handleFileSelect} />
                {videoPreview ? (
                  <div className="relative">
                    <video src={videoPreview} style={{ filter: reelFilter }} className="w-full rounded-xl max-h-[65vh] bg-black object-contain" controls playsInline />
                    <div className="mt-3 flex items-center gap-2 text-sm">
                      <button type="button" onClick={() => setVoiceOpen(true)} className="flex items-center gap-1.5 rounded-full bg-secondary/60 px-3 py-1.5 font-semibold text-foreground"><Mic className="h-4 w-4" />{voice ? "Re-record voiceover" : "Add voiceover"}</button>
                      {voice && <button type="button" onClick={() => setVoice(null)} className="text-xs text-muted-foreground underline">Remove voiceover</button>}
                    </div>
                    <div className="mt-3"><FilterStrip value={reelFilter} onChange={setReelFilter} thumb={reelThumb} /></div>
                    <button onClick={() => { setVideoFile(null); setVideoPreview(null); setRemixDraft(null); setVoice(null); }} className="absolute top-2 right-2 w-8 h-8 rounded-full bg-background/80 flex items-center justify-center"><X className="w-4 h-4 text-foreground" /></button>
                  </div>
                ) : (
                  <button onClick={() => fileRef.current?.click()} className="depth-press w-full py-16 rounded-xl border-2 border-dashed border-border flex flex-col items-center gap-3">
                    <Upload className="w-10 h-10 text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">Tap to upload video</span>
                  </button>
                )}
              </div>
              <div className="liquid-glass rounded-2xl p-4 relative z-10">
                <label className="text-caption text-muted-foreground block mb-2">Caption</label>
                <textarea value={caption} onChange={e => setCaption(e.target.value)} placeholder="Write a caption..." className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none resize-none h-20" />
              </div>
              {prefs.aiCaptions && (
                <div className="liquid-glass rounded-2xl p-4 relative z-10">
                  <button type="button" disabled={suggesting} onClick={async () => { setSuggesting(true); const r = await suggestCaptions({ mediaType: "video", music: musicTitle, hint: caption }); setSuggestions(r.captions); if (!r.ai) toast.info("Showing built-in ideas — the AI service isn't connected yet"); setSuggesting(false); }} className="rounded-full bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary disabled:opacity-60">{suggesting ? "Thinking…" : "✨ Suggest caption"}</button>
                  <div className="mt-2 flex flex-col gap-1.5">{suggestions.map(c => <button key={c} type="button" onClick={() => { setCaption(c); setSuggestions([]); }} className="rounded-xl bg-secondary/50 px-3 py-2 text-left text-xs text-foreground">{c}</button>)}</div>
                </div>
              )}
              {videoFile && (
                <div className="liquid-glass rounded-2xl p-4 relative z-10 space-y-2">
                  <label className="flex items-center justify-between text-sm text-foreground">Auto captions<input type="checkbox" checked={autoCaptions} onChange={e => setAutoCaptions(e.target.checked)} aria-label="Auto captions" /></label>
                  <p className="text-[11px] text-muted-foreground">The speech in your video is turned into subtitles. Fix any mistakes before you post. Viewers can turn captions off.</p>
                  {autoCaptions && captionState === "working" && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Listening to your video…</p>}
                  {autoCaptions && captionState === "none" && <p className="text-xs text-muted-foreground">No speech found, so there are no captions.</p>}
                  {autoCaptions && captionState === "failed" && <p className="text-xs text-muted-foreground">Couldn't make captions right now. <button type="button" className="font-semibold text-primary" onClick={() => videoFile && void runCaptions(videoFile)}>Try again</button></p>}
                  {autoCaptions && captionLines.length > 0 && (
                    <ul className="max-h-56 space-y-1.5 overflow-y-auto" aria-label="Caption lines">
                      {captionLines.map((c, idx) => (
                        <li key={`${c.start}-${idx}`} className="flex items-center gap-2">
                          <span className="w-10 shrink-0 text-[10px] tabular-nums text-muted-foreground">{Math.floor(c.start / 60)}:{String(Math.floor(c.start % 60)).padStart(2, "0")}</span>
                          <input value={c.text} maxLength={140} aria-label={`Caption at ${Math.round(c.start)} seconds`} onChange={e => setCaptionLines(lines => lines.map((l, j) => j === idx ? { ...l, text: e.target.value } : l))} className="min-w-0 flex-1 rounded-lg bg-secondary/60 px-2 py-1 text-sm text-foreground outline-none" />
                          <button type="button" aria-label="Delete caption line" onClick={() => setCaptionLines(lines => lines.filter((_, j) => j !== idx))} className="text-muted-foreground"><X className="h-4 w-4" /></button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <div className="liquid-glass rounded-2xl p-4 relative z-10 space-y-3">
                {remixDraft && (
                  <p className="flex items-center gap-2 rounded-xl bg-secondary/60 px-3 py-2 text-xs text-foreground"><Repeat className="h-4 w-4" />Remix of @{remixDraft.username}. They'll be credited on your reel.
                    <button type="button" onClick={() => setRemixDraft(null)} className="ml-auto text-muted-foreground" aria-label="Remove Remix credit"><X className="h-4 w-4" /></button></p>
                )}
                <p className="text-caption text-muted-foreground">Reel settings</p>
                {([["is_trial", "Trial reel (non-followers first)"], ["allow_comments", "Allow comments"], ["allow_download", "Allow downloads"], ["allow_remix", "Allow Remix"], ["hide_likes", "Hide like count"]] as const).map(([k, label]) => (
                  <label key={k} className="flex items-center justify-between text-sm text-foreground">{label}<input type="checkbox" checked={Boolean(opts[k])} onChange={e => setOpts(o => ({ ...o, [k]: e.target.checked }))} className="h-5 w-5 accent-[hsl(var(--primary))]" /></label>
                ))}
                <label className="flex items-center justify-between text-sm text-foreground">Sensitive content label
                  <select value={opts.sensitivity} onChange={e => setOpts(o => ({ ...o, sensitivity: Number(e.target.value) as Sensitivity }))} aria-label="Sensitive content label" className="rounded-lg bg-secondary/60 px-2 py-1 text-sm">
                    {SENSITIVITY_LABELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
                  </select>
                </label>
                <label className="flex items-center justify-between text-sm text-foreground">Who can watch
                  <select value={opts.visibility} onChange={e => setOpts(o => ({ ...o, visibility: e.target.value as "public" | "followers" | "subscribers" }))} className="rounded-lg bg-secondary/60 px-2 py-1 text-sm"><option value="public">Everyone</option><option value="followers">Followers</option>{canSub && <option value="subscribers">Subscribers only</option>}</select>
                </label>
              </div>
              <div className="liquid-glass rounded-2xl p-4 relative z-10">
                <label className="text-caption text-muted-foreground block mb-2">Music (optional)</label>
                <button type="button" onClick={() => setReelPicker(true)} className="w-full text-left text-sm text-foreground">{reelTrack ? `♪ ${reelTrack.title} — ${reelTrack.artist}` : "Tap to choose a song…"}</button>
                {reelTrack && <MusicClipPicker track={reelTrack} start={reelClip.start} len={reelClip.len} onChange={(start, len) => setReelClip({ start, len })} />}
                <MusicPicker open={reelPicker} onClose={() => setReelPicker(false)} onPick={(t) => { setReelTrack(t); setMusicTitle(t.title); }} />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {openComments && (
          <motion.div initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} className="fixed inset-x-0 bottom-0 z-[60] max-h-[70vh] rounded-t-3xl liquid-glass bg-background/95 flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border relative z-10">
              <span className="font-semibold text-foreground">Comments</span>
              <button onClick={() => setOpenComments(null)} aria-label="Close comments"><X className="w-5 h-5 text-foreground" /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-3 space-y-3 relative z-10">
              {comments.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No comments yet. Be the first!</p>}
              {comments.map(c => (
                <div key={c.id} className="text-sm">
                  <button
                    onClick={() => c.profile?.user_id && navigate(`/profile/${c.profile.user_id}`)}
                    disabled={!c.profile?.user_id}
                    className="font-semibold text-foreground mr-2 disabled:cursor-default"
                  >
                    {c.profile?.username || c.profile?.display_name || "user"}
                  </button>
                  <RichText text={c.content} className="text-foreground/90" />
                  <div className="mt-0.5 flex gap-3 text-[11px] text-muted-foreground">
                    <span>{timeAgo(c.created_at)}</span>
                    {c.profile?.username && <button onClick={() => { setNewComment(`@${c.profile.username} `); commentInput.current?.focus(); }} className="font-semibold">Reply</button>}
                    {c.user_id === user?.id && <button onClick={() => void deleteComment(c)} className="font-semibold">Delete</button>}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-2 p-4 border-t border-border relative z-10">
              <input ref={commentInput} value={newComment} onChange={e => setNewComment(e.target.value)} onKeyDown={e => e.key === "Enter" && postComment()} placeholder="Add a comment..." className="flex-1 bg-muted rounded-full px-4 py-2 text-sm text-foreground outline-none" />
              <button onClick={postComment} className="px-4 py-2 rounded-full bg-primary text-primary-foreground text-sm font-semibold">Post</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
        {auroraReel && (
          <ReelAurora
            reel={auroraReel.reel}
            video={videoRefs.current.get(auroraReel.index) ?? null}
            onClose={() => setAuroraReel(null)}
            onComment={(text) => {
              const r = auroraReel.reel; setAuroraReel(null);
              if (r.allow_comments === false) { toast.info("Comments are turned off for this reel"); return; }
              void loadComments(r.id); setNewComment(text);
            }}
            onSearch={(q) => { setAuroraReel(null); navigate(`/search?q=${encodeURIComponent(q)}`); }}
          />
        )}
      {tipReel && (
        <TipAndSubscribeModal open onOpenChange={o => { if (!o) setTipReel(null); }} mode="tip" creatorId={tipReel.user_id} creatorName={tipReel.profile?.username || tipReel.profile?.display_name || "creator"} />
      )}
      {shareReelTarget && (
        <ShareSheet
          open
          onOpenChange={o => { if (!o) setShareReelTarget(null); }}
          target={{ kind: "reel", id: shareReelTarget.id, mediaUrl: shareReelTarget.video_url, mediaType: "video", caption: shareReelTarget.caption, username: shareReelTarget.profile?.username, link: `${window.location.origin}/reels?r=${shareReelTarget.id}` }}
        />
      )}
    </div>
  );
};

export default ReelsPage;
