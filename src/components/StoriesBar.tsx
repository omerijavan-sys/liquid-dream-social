import { mediaStorage } from "@/lib/mediaStorage";
import { BLANK_POSTER } from "@/lib/blankPoster";
import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, X, ChevronLeft, ChevronRight, Play, MessageCircle, Send, Eye, Star, Link2 } from "lucide-react";
import { openLink } from "@/utils/openLink";
import { runInBackground } from "@/utils/backgroundUpload";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { isVideoMedia } from "@/utils/media";
import { useNavigate } from "react-router-dom";
import PostMusicPlayer from "@/components/PostMusicPlayer";
import { UPLOAD_CACHE } from "@/utils/media";
import { StickerView, type StorySticker } from "@/features/stories/StorySticker";
import StoryCamera from "@/features/stories/StoryCamera";
import StoryComposer, { type StoryDraft } from "@/features/stories/StoryComposer";
import { bakeMusic, isBaked, markBaked } from "@/utils/bakeMusic";
import { MusicStickerView, type MusicStickerData } from "@/features/stories/MusicSticker";
import { StoryTextsView, type StoryText } from "@/features/stories/StoryText";
import { livePos, useMusic } from "@/services/MusicEngine";
import { holdFeedMedia } from "@/lib/mediaHold";
import { getSeenStoryIds, getStoryViewers, recordStoryView, type StoryViewer } from "@/features/stories/storyData";
import { MAX_STORY_REPLY, sendStoryReply } from "@/features/stories/storyReply";

interface StoryBubbleProps {
  name: string;
  imageUrl?: string | null;
  initial: string;
  gradient: string;
  hasNew?: boolean;
  index: number;
  onClick?: () => void;
  isAdd?: boolean;
}

const StoryBubble = ({ name, imageUrl, initial, gradient, hasNew = true, index, onClick, isAdd }: StoryBubbleProps) => (
  <motion.button
    initial={{ opacity: 0, scale: 0.8 }}
    animate={{ opacity: 1, scale: 1 }}
    transition={{ delay: index * 0.05, duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
    className="flex flex-col items-center gap-1.5 min-w-[4.5rem] depth-press"
    onClick={onClick}
  >
    <div className={`relative w-16 h-16 rounded-full ${hasNew ? "p-[2px]" : "p-[1px]"}`}
      style={{ background: hasNew ? gradient : "hsla(var(--glass-border) / 0.15)" }}
    >
      <div className="w-full h-full rounded-full bg-background p-[2px]">
        <div className="w-full h-full rounded-full liquid-glass flex items-center justify-center overflow-hidden">
          {imageUrl ? (
            <img src={imageUrl} alt={name} className="w-full h-full object-cover rounded-full" />
          ) : isAdd ? (
            <Plus className="w-6 h-6 text-primary relative z-10" />
          ) : (
            <span className="text-lg font-semibold text-foreground relative z-10">{initial}</span>
          )}
        </div>
      </div>
    </div>
    <span className="text-caption text-foreground/70 truncate w-full text-center">{name}</span>
  </motion.button>
);

interface StoryView {
  id: string;
  user_id: string;
  image_url: string;
  cover_url?: string | null;
  display_name: string;
  created_at: string;
  music_title?: string | null;
  music_artist?: string | null;
  music_art_url?: string | null;
  music_url?: string | null;
  music_youtube_id?: string | null;
  music_start?: number | null;
  music_len?: number | null;
  music_volume?: number | null;
  close_friends?: boolean;
  link_url?: string | null;
  story_sticker?: StorySticker | null;
  music_sticker?: MusicStickerData | null;
  story_texts?: StoryText[] | null;
  progress?: number;
}

/**
 * The song on an open story: tells the viewer once the song is really playing (so the story's timer waits for it,
 * instead of the song arriving after the story is over) and shows the song sticker, with lyrics in time with the song.
 */
const StoryMusicLayer = ({ story, videoRef, onReady }: { story: StoryView; videoRef: React.RefObject<HTMLVideoElement>; onReady: () => void }) => {
  const m = useMusic();
  const playing = !!m.track?.key.startsWith("post|") && !m.paused && !m.loading;
  useEffect(() => { if (playing) onReady(); }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  const lyrics = story.music_sticker?.style === "lyrics";
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!lyrics) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 250);
    return () => window.clearInterval(id);
  }, [lyrics, story.id]);
  if (!story.music_sticker || !story.music_title) return null;
  const start = story.music_start ?? 0;
  const len = Math.max(1, story.music_len ?? 15);
  const v = videoRef.current;
  // Videos carry the song (or follow it), so their own clock is the song's clock; photos follow the playing song.
  const pos = v && isVideoMedia(story.image_url) ? v.currentTime % len : playing ? Math.max(0, livePos() - start) : 0;
  return <MusicStickerView data={story.music_sticker} song={{ title: story.music_title, artist: story.music_artist, art: story.music_art_url }} pos={pos} />;
};

const StoriesBar = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [stories, setStories] = useState<StoryView[]>([]);
  const [viewingStory, setViewingStory] = useState<StoryView | null>(null);
  const [uploading, setUploading] = useState(false);
  // The picked photo/video waits in the story editor (music, sticker, link, Close friends) until it's shared.
  const [draftFile, setDraftFile] = useState<File | null>(null);
  // "Add Yours" from someone's story starts the editor with that sticker.
  const [pendingSticker, setPendingSticker] = useState<StorySticker | null>(null);
  // Feed videos pause while a story or the story editor is open, and pick up again when it closes.
  const storyOpen = !!viewingStory || !!draftFile;
  useEffect(() => (storyOpen ? holdFeedMedia() : undefined), [storyOpen]);
  const barRef = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const progressRef = useRef<number>();
  const storyProgressRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [storyDuration, setStoryDuration] = useState(5000);
  // A story with a song that plays alongside it (not locked in) waits for the song before its timer starts.
  const liveSong = !!viewingStory?.music_title && !isBaked(viewingStory.music_url);
  const [songReady, setSongReady] = useState(true);
  useEffect(() => {
    if (!liveSong) { setSongReady(true); return; }
    setSongReady(false);
    const t = window.setTimeout(() => setSongReady(true), 6000); // never stall on a song that won't load
    return () => window.clearTimeout(t);
  }, [viewingStory?.id, liveSong]);
  const holding = paused || !songReady;
  // A photo with a song stays up for the chosen part of the song, like Instagram.
  useEffect(() => {
    if (viewingStory?.music_title && !isVideoMedia(viewingStory.image_url)) setStoryDuration(Math.min(60, Math.max(5, viewingStory.music_len ?? 15)) * 1000);
  }, [viewingStory?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Portrait photos/videos fill the whole screen; wide ones stay whole over a blurred copy of themselves.
  const [storyCover, setStoryCover] = useState(true);
  const fit = storyCover ? "object-cover" : "object-contain";
  // Stories this user has already watched (their ring goes grey and they move to the end).
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const storyIdsKey = stories.map(s => s.id).join(",");
  const myId = user?.id;
  useEffect(() => {
    if (!myId || !storyIdsKey) return;
    void getSeenStoryIds(myId, storyIdsKey.split(",")).then(setSeen);
  }, [myId, storyIdsKey]);
  // Rings and order only refresh once the viewer closes, so playback order never shifts while you watch.
  const [ringSeen, setRingSeen] = useState<Set<string>>(seen);
  useEffect(() => { if (!viewingStory) setRingSeen(seen); }, [seen, viewingStory]);
  const isUnseen = useCallback((st: StoryView) => st.user_id !== user?.id && !ringSeen.has(st.id), [ringSeen, user?.id]);
  // One circle per person: all of someone's live stories sit together, oldest first (the order you watch them in).
  // Your own circle comes first, then people with stories you haven't seen yet.
  const groups = useMemo(() => {
    const m = new Map<string, StoryView[]>();
    for (const st of stories) { const a = m.get(st.user_id); if (a) a.push(st); else m.set(st.user_id, [st]); }
    const rank = (g: StoryView[]) => (g[0].user_id === user?.id ? 0 : g.some(isUnseen) ? 1 : 2);
    return [...m.values()]
      .map(list => [...list].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at)))
      .sort((a, b) => rank(a) - rank(b));
  }, [stories, user?.id, isUnseen]);
  const flat = useMemo(() => groups.flat(), [groups]);
  const viewingGroup = viewingStory ? groups.find(g => g[0].user_id === viewingStory.user_id) ?? [] : [];
  const viewingIndex = viewingStory ? viewingGroup.findIndex(x => x.id === viewingStory.id) : -1;
  // The progress bar is painted straight onto the DOM so the video never competes with React re-renders.
  const paint = (p: number) => { storyProgressRef.current = p; if (barRef.current) barRef.current.style.width = `${p * 100}%`; };
  const advance = useCallback(() => {
    if (!viewingStory) return;
    const index = flat.findIndex(story => story.id === viewingStory.id);
    setStoryDuration(5000);
    paint(0);
    setPaused(false);
    setViewingStory(flat[index + 1] || null);
  }, [flat, viewingStory]);
  const back = useCallback(() => {
    if (!viewingStory) return;
    const index = flat.findIndex(story => story.id === viewingStory.id);
    setStoryDuration(5000);
    paint(0);
    setPaused(false);
    if (videoRef.current) videoRef.current.currentTime = 0;
    // first story: just restart it
    if (index > 0) setViewingStory(flat[index - 1]);
  }, [flat, viewingStory]);
  // Tap left third = previous, the rest = next; press and hold = pause.
  const holdTimer = useRef<number>();
  const held = useRef(false);
  const zoneDown = () => { held.current = false; holdTimer.current = window.setTimeout(() => { held.current = true; setPaused(true); }, 220); };
  const zoneUp = (e: React.PointerEvent<HTMLElement>) => {
    window.clearTimeout(holdTimer.current);
    if (held.current) { setPaused(false); held.current = false; return; }
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX - r.left < r.width * 0.35) back(); else advance();
  };
  const openStory = (story: StoryView) => {
    paint(0);
    setPaused(false);
    setViewingStory(story);
  };

  // Fetch stories from DB — only those < 24 hours old
  useEffect(() => {
    const fetchStories = async () => {
      const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data } = await supabase
        .from("posts")
        .select("id, media_url, user_id, created_at, visibility, link_url, story_sticker, music_title, music_artist, music_art_url, music_url, music_youtube_id, music_start, music_len, music_volume, music_sticker, story_texts")
        .eq("media_type", "story")
        .gte("created_at", twentyFourHoursAgo)
        .order("created_at", { ascending: false })
        .limit(60);
      // Muted people's stories stay out of the row (Settings › Muted accounts). They aren't told.
      const me = (await supabase.auth.getSession()).data.session?.user.id;
      const muted = new Set<string>();
      if (me) {
        const { data: mutes } = await supabase.from("user_mutes").select("muted_id, mute_stories").eq("owner_id", me);
        for (const m of mutes ?? []) if (m.mute_stories !== false) muted.add(m.muted_id);
      }
      const rows = (data ?? []).filter(s => !muted.has(s.user_id));

      if (rows.length > 0) {
        const userIds = [...new Set(rows.map(s => s.user_id))];
        const { data: profiles } = await supabase
          .from("profiles")
          .select("user_id, display_name, avatar_url")
          .in("user_id", userIds);
        const profileMap = new Map(profiles?.map(p => [p.user_id, p]) || []);
        setStories(rows.map(s => ({
          id: s.id,
          user_id: s.user_id,
          image_url: s.media_url || "",
          cover_url: profileMap.get(s.user_id)?.avatar_url || (isVideoMedia(s.media_url || "") ? null : s.media_url),
          display_name: profileMap.get(s.user_id)?.display_name || "User",
          created_at: s.created_at,
          music_title: s.music_title,
          music_artist: s.music_artist,
          music_art_url: s.music_art_url,
          music_url: s.music_url,
          music_youtube_id: s.music_youtube_id,
          music_start: (s as any).music_start,
          music_len: (s as any).music_len,
          music_volume: (s as any).music_volume,
          music_sticker: (s.music_sticker as MusicStickerData | null) ?? null,
          story_texts: (s.story_texts as StoryText[] | null) ?? null,
          close_friends: s.visibility === "close_friends",
          link_url: (s as { link_url?: string | null }).link_url ?? null,
          story_sticker: ((s as { story_sticker?: unknown }).story_sticker as StorySticker | null) ?? null,
        })));
      } else setStories([]);
    };
    fetchStories();
    const again = () => { void fetchStories(); };
    window.addEventListener("prime:stories-changed", again);
    return () => window.removeEventListener("prime:stories-changed", again);
  }, []);

  // Who is live right now
  const [lives, setLives] = useState<{ id: string; host_id: string; name: string; avatar: string | null }[]>([]);
  useEffect(() => {
    const load = async () => {
      const since = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
      const { data } = await supabase.from("live_streams" as never).select("id,host_id").eq("status", "live").gte("started_at", since).order("started_at", { ascending: false }).limit(15) as { data: { id: string; host_id: string }[] | null };
      if (!data?.length) { setLives([]); return; }
      const { data: profs } = await supabase.from("profiles").select("user_id,display_name,username,avatar_url").in("user_id", data.map(d => d.host_id));
      const pm = new Map((profs ?? []).map(p => [p.user_id, p]));
      setLives(data.map(d => ({ id: d.id, host_id: d.host_id, name: pm.get(d.host_id)?.username || pm.get(d.host_id)?.display_name || "Live", avatar: pm.get(d.host_id)?.avatar_url ?? null })));
    };
    void load();
    const ch = supabase.channel("live-now").on("postgres_changes", { event: "*", schema: "public", table: "live_streams" }, () => { void load(); }).subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, []);

  // Count a view the first time someone else's story is opened.
  useEffect(() => {
    if (!myId || !viewingStory || viewingStory.user_id === myId || seen.has(viewingStory.id)) return;
    const id = viewingStory.id;
    setSeen(prev => new Set(prev).add(id));
    void recordStoryView(id, myId);
  }, [viewingStory, myId, seen]);

  // Who has seen your own story.
  const [viewers, setViewers] = useState<StoryViewer[] | null>(null);
  const [viewersOpen, setViewersOpen] = useState(false);
  const ownStoryId = viewingStory && viewingStory.user_id === user?.id ? viewingStory.id : null;
  useEffect(() => {
    setViewers(null); setViewersOpen(false);
    if (!ownStoryId) return;
    void getStoryViewers(ownStoryId).then(setViewers);
  }, [ownStoryId]);

  // Keep the remaining display time while a story is paused.
  useEffect(() => {
    if (!viewingStory || holding) return;
    if (isVideoMedia(viewingStory.image_url)) return;
    const start = Date.now() - storyProgressRef.current * storyDuration;
    const duration = storyDuration;
    const tick = () => {
      const elapsed = Date.now() - start;
      const p = Math.min(elapsed / duration, 1);
      paint(p);
      if (p < 1) {
        progressRef.current = requestAnimationFrame(tick);
      } else {
        advance();
      }
    };
    progressRef.current = requestAnimationFrame(tick);
    return () => { if (progressRef.current) cancelAnimationFrame(progressRef.current); };
  }, [viewingStory, storyDuration, holding, advance]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (holding) video.pause();
    else void video.play().catch(() => {});
  }, [holding, viewingStory?.id]);
  useEffect(() => {
    if (!viewingStory) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setViewingStory(null); };
    window.addEventListener("keydown", close);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", close); };
  }, [viewingStory]);

  // Preload whatever comes next so tapping forward (or a video ending) starts instantly instead of stalling.
  useEffect(() => {
    if (!viewingStory) return;
    const next = flat[flat.findIndex(x => x.id === viewingStory.id) + 1];
    if (!next?.image_url) return;
    if (isVideoMedia(next.image_url)) {
      const v = document.createElement("video");
      v.preload = "auto"; v.muted = true; v.src = next.image_url; v.load();
      return () => { v.removeAttribute("src"); v.load(); };
    }
    const img = new Image(); img.src = next.image_url;
  }, [viewingStory, flat]);

  const [addMenu, setAddMenu] = useState(false);
  const [storyCam, setStoryCam] = useState<"boomerang" | "layout" | null>(null);
  const handleAddStory = () => setAddMenu(true);

  const handleReaction = async (emoji: string) => {
    if (!viewingStory || !user) {
      toast.error("Sign in to react to a story");
      return;
    }
    if (viewingStory.user_id === user.id) return;
    const { error } = await supabase.from("messages").insert({
      sender_id: user.id,
      receiver_id: viewingStory.user_id,
      content: `Reacted to your story: ${emoji}`,
    });
    if (error) {
      toast.error("Couldn't send your reaction");
      return;
    }
    toast.success("Story reaction sent");
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!file || !user) return;
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) { toast.error("Pick a photo or video"); return; }
    setDraftFile(file);
  };

  const shareStory = (d: StoryDraft) => {
    if (!user) return;
    setDraftFile(null); setPendingSticker(null);
    const uid = user.id;
    const name = user.user_metadata?.full_name || "You";
    const { track, closeFriends, link, sticker: storySticker, musicSticker, texts } = d;
    let isVideo = d.file.type.startsWith("video/");
    setUploading(true);
    runInBackground("Posting your story", async (progress) => {
      let file = d.file;
      let songBaked = false;
      // Lock the song into the story itself (a photo with a song becomes a video as long as the chosen part, like Instagram).
      if (track?.streamUrl) {
        progress("Adding your song…");
        const withSong = await bakeMusic(file, isVideo ? "video" : "image", { url: track.streamUrl, start: d.clip.start, len: d.clip.len }, (p) => progress(`Adding your song… ${p}%`));
        if (withSong) { file = withSong; isVideo = true; songBaked = true; }
      }
      progress("Uploading story…");
      const ext = file.name.split(".").pop();
      const path = `${uid}/story_${Date.now()}.${ext}`;
      const { error: uploadErr } = await mediaStorage.upload(path, file, { cacheControl: UPLOAD_CACHE, onProgress: progress });
      if (uploadErr) throw uploadErr;
      const { data: { publicUrl } } = mediaStorage.getPublicUrl(path);
      const musicUrl = songBaked ? markBaked(track?.streamUrl) : track?.streamUrl ?? null;
      const { data: post, error } = await supabase.from("posts").insert({
        user_id: uid,
        media_url: publicUrl,
        media_type: "story",
        caption: "Story",
        visibility: closeFriends ? "close_friends" : "public",
        link_url: link,
        story_sticker: storySticker,
        story_texts: texts,
        music_title: track?.title ?? null,
        music_artist: track?.artist ?? null,
        music_art_url: track?.artwork ?? null,
        music_url: musicUrl,
        music_youtube_id: track?.id ?? null,
        ...(track ? { music_start: d.clip.start, music_len: d.clip.len, music_sticker: musicSticker } : {}),
      } as any).select("id").single();
      if (error) throw error;
      return { id: post.id, publicUrl, musicUrl };
    }, (r) => {
      setUploading(false);
      setStories(prev => [{
        id: r.id,
        user_id: uid,
        image_url: r.publicUrl,
        cover_url: isVideo ? null : r.publicUrl,
        display_name: name,
        created_at: new Date().toISOString(),
        music_title: track?.title,
        music_artist: track?.artist,
        music_art_url: track?.artwork,
        music_url: r.musicUrl,
        music_youtube_id: track?.id,
        music_start: track ? d.clip.start : null,
        music_len: track ? d.clip.len : null,
        close_friends: closeFriends,
        link_url: link,
        story_sticker: storySticker,
        music_sticker: track ? musicSticker : null,
        story_texts: texts,
      }, ...prev]);
    }, () => setUploading(false));
    toast.info("Posting your story in the background");
  };

  // ---- Story comments ----
  const [commentText, setCommentText] = useState("");
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [storyComments, setStoryComments] = useState<{ id: string; content: string; user_id: string; name: string }[]>([]);
  const loadStoryComments = useCallback(async (storyId: string) => {
    const { data } = await supabase.from("story_comments" as any).select("id, content, user_id").eq("story_id", storyId).order("created_at", { ascending: true }).limit(100);
    const rows = (data ?? []) as any[];
    const ids = [...new Set(rows.map(r => r.user_id))];
    const { data: profs } = ids.length ? await supabase.from("profiles").select("user_id, username, display_name").in("user_id", ids) : { data: [] as any[] };
    const pm = new Map((profs ?? []).map(p => [p.user_id, p]));
    setStoryComments(rows.map(r => ({ ...r, name: pm.get(r.user_id)?.username || pm.get(r.user_id)?.display_name || "user" })));
  }, []);
  useEffect(() => {
    setCommentsOpen(false); setCommentText("");
    if (!viewingStory) { setStoryComments([]); return; }
    void loadStoryComments(viewingStory.id);
    const ch = supabase.channel(`story-comments-${viewingStory.id}`).on("postgres_changes", { event: "INSERT", schema: "public", table: "story_comments", filter: `story_id=eq.${viewingStory.id}` }, () => { void loadStoryComments(viewingStory.id); }).subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [viewingStory?.id, loadStoryComments]); // eslint-disable-line react-hooks/exhaustive-deps
  const sendStoryComment = async () => {
    if (!viewingStory || !user || !commentText.trim()) return;
    const text = commentText.trim();
    const { error } = await supabase.from("story_comments" as any).insert({ story_id: viewingStory.id, user_id: user.id, content: text } as any);
    if (error) { toast.error("Couldn't post your comment"); return; }
    setCommentText("");
    void loadStoryComments(viewingStory.id);
  };

  // ---- Story replies (private DM with a preview of the story) ----
  const [replyText, setReplyText] = useState("");
  const [replySending, setReplySending] = useState(false);
  useEffect(() => { setReplyText(""); }, [viewingStory?.id]);
  const sendReply = async () => {
    if (!viewingStory || !user) { toast.error("Sign in to reply to a story"); return; }
    if (!replyText.trim() || replySending) return;
    setReplySending(true);
    const ok = await sendStoryReply(user.id, { id: viewingStory.id, user_id: viewingStory.user_id, preview_url: viewingStory.cover_url || viewingStory.image_url || null }, replyText);
    setReplySending(false);
    if (!ok) { toast.error("Couldn't send your reply"); return; }
    setReplyText("");
    toast.success(`Reply sent to ${viewingStory.display_name || "them"}`);
  };

  return (
    <>
      <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={handleFileSelect} />
      <div className="px-4 py-3">
        <div className="flex gap-3 overflow-x-auto scrollbar-none">
          <StoryBubble name={uploading ? "Posting..." : "Your Story"} initial="+" gradient="linear-gradient(135deg, hsl(210, 100%, 60%), hsl(260, 80%, 60%))" hasNew={false} index={0} onClick={handleAddStory} isAdd />
          {lives.map(l => (
            <button key={l.id} onClick={() => navigate(`/live/${l.id}`)} className="flex shrink-0 flex-col items-center gap-1.5" aria-label={`Watch ${l.name} live`}>
              <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-tr from-red-600 to-fuchsia-500 p-[3px]">
                <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-background bg-secondary text-sm font-bold">{l.avatar ? <img src={l.avatar} alt="" className="h-full w-full object-cover" /> : l.name[0]?.toUpperCase()}</span>
                <span className="absolute -bottom-1 rounded bg-red-600 px-1.5 text-[9px] font-bold uppercase tracking-wide text-white">Live</span>
              </span>
              <span className="w-16 truncate text-center text-[11px] text-foreground">{l.name}</span>
            </button>
          ))}
          {groups.map((g, i) => (
            <div key={g[0].user_id} className="relative shrink-0">
              <StoryBubble name={g[0].display_name} imageUrl={g[0].cover_url} initial={g[0].display_name[0]} gradient={g.some(x => x.close_friends && isUnseen(x)) ? "linear-gradient(135deg, hsl(142, 70%, 45%), hsl(150, 80%, 38%))" : "linear-gradient(135deg, hsl(350, 80%, 58%), hsl(280, 70%, 55%))"} hasNew={g[0].user_id === user?.id || g.some(isUnseen)} index={i + 1} onClick={() => openStory(g.find(isUnseen) ?? g[0])} />
              {g.length > 1 && <span aria-label={`${g.length} stories`} className="pointer-events-none absolute right-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-background bg-primary px-1 text-[10px] font-bold text-primary-foreground">{g.length}</span>}
            </div>
          ))}
        </div>
        {uploading && <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground" role="status"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />Your story is posting in the background. You can keep browsing.</div>}
      </div>

      {addMenu && createPortal(
        <div className="fixed inset-0 z-[110] flex items-end bg-black/60" onClick={() => setAddMenu(false)}>
          <div role="menu" aria-label="Add to your story" onClick={e => e.stopPropagation()} className="w-full rounded-t-3xl bg-background p-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-muted-foreground/30" />
            {([["Photo or video", "From your gallery or camera", () => fileRef.current?.click()], ["Boomerang", "A short burst that plays forward and back", () => setStoryCam("boomerang")], ["Layout", "Several photos in one picture", () => setStoryCam("layout")]] as const).map(([label, desc, run]) => (
              <button key={label} type="button" role="menuitem" onClick={() => { setAddMenu(false); run(); }} className="flex w-full flex-col rounded-xl px-4 py-3 text-left hover:bg-muted"><span className="text-sm font-semibold text-foreground">{label}</span><span className="text-xs text-muted-foreground">{desc}</span></button>
            ))}
          </div>
        </div>, document.body)}
      {storyCam && <StoryCamera mode={storyCam} onClose={() => setStoryCam(null)} onDone={(f) => { setStoryCam(null); setDraftFile(f); }} />}
      {draftFile && <StoryComposer file={draftFile} initialSticker={pendingSticker} onShare={shareStory} onClose={() => { setDraftFile(null); setPendingSticker(null); }} />}

      {createPortal(<AnimatePresence>
        {viewingStory && (
          <motion.div data-keep-playing role="dialog" aria-label="Story viewer" aria-modal="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[100] bg-background flex flex-col">
            {/* Progress bar */}
            <div className="absolute top-4 safe-area-top left-4 right-4 z-20 bg-background/70 rounded-lg p-3">
              <div className="flex gap-1">
                {(viewingGroup.length ? viewingGroup : [viewingStory]).map((x, i) => (
                  <div key={x.id} className="h-0.5 flex-1 overflow-hidden rounded-full bg-muted">
                    {i === Math.max(0, viewingIndex)
                      ? <div ref={barRef} className="h-full rounded-full bg-primary" style={{ width: "0%" }} />
                      : <div className="h-full rounded-full bg-primary" style={{ width: i < viewingIndex ? "100%" : "0%" }} />}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between mt-3">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => navigate(viewingStory.user_id === user?.id ? "/profile" : `/profile/${viewingStory.user_id}`)}
                    aria-label={`Open ${viewingStory.display_name}'s profile`}
                    className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center text-foreground text-sm font-bold"
                  >
                    {viewingStory.display_name[0]}
                  </button>
                  <button
                    onClick={() => navigate(viewingStory.user_id === user?.id ? "/profile" : `/profile/${viewingStory.user_id}`)}
                    className="text-foreground text-sm font-medium truncate"
                  >
                    {viewingStory.display_name}
                  </button>
                  <span className="text-muted-foreground text-xs">{new Date(viewingStory.created_at).toLocaleTimeString()}</span>
                  {viewingStory.close_friends && <span className="flex items-center gap-1 rounded-full bg-green-600 px-2 py-0.5 text-[10px] font-semibold text-white"><Star className="h-3 w-3 fill-white" />Close friends</span>}
                </div>
                <Button variant="secondary" size="icon" aria-label="Close story" onClick={() => setViewingStory(null)} className="w-8 h-8 rounded-full"><X /></Button>
              </div>
            </div>
            {viewingStory.music_title && (
              <div className={viewingStory.music_sticker ? "absolute left-3 top-[4.5rem] z-20 max-w-[70%] rounded-full bg-black/35 px-3 py-1 text-white backdrop-blur-md [&_*]:text-white" : "absolute left-3 right-3 top-24 z-20 rounded-2xl bg-background/85 p-2 backdrop-blur-xl"}>
                <PostMusicPlayer autoStart paused={paused || commentsOpen} music={{
                  title: viewingStory.music_title,
                  artist: viewingStory.music_artist,
                  art_url: viewingStory.music_art_url,
                  stream_url: viewingStory.music_url,
                  youtube_id: viewingStory.music_youtube_id,
                  start: viewingStory.music_start,
                  len: viewingStory.music_len,
                  volume: viewingStory.music_volume,
                }} />
              </div>
            )}
            {!storyCover && !isVideoMedia(viewingStory.image_url) && <img src={viewingStory.image_url} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-2xl" />}
            <div className="absolute inset-0 flex items-center justify-center">
              {isVideoMedia(viewingStory.image_url) ? (
                <video ref={videoRef} key={viewingStory.id} src={viewingStory.image_url} poster={viewingStory.cover_url || BLANK_POSTER} autoPlay playsInline preload="auto" disablePictureInPicture className={`h-full w-full ${fit}`} onLoadedMetadata={e => setStoryCover(e.currentTarget.videoHeight / Math.max(1, e.currentTarget.videoWidth) >= 1.2)} onEnded={advance} onTimeUpdate={event => {
                  const video = event.currentTarget;
                  if (Number.isFinite(video.duration)) {
                    const progress = video.currentTime / video.duration;
                    paint(progress);
                  }
                }} />
              ) : (
                <img src={viewingStory.image_url} alt="Story" className={`h-full w-full ${fit}`} onLoad={e => setStoryCover(e.currentTarget.naturalHeight / Math.max(1, e.currentTarget.naturalWidth) >= 1.2)} />
              )}
              <StoryMusicLayer story={viewingStory} videoRef={videoRef} onReady={() => setSongReady(true)} />
              <StoryTextsView texts={viewingStory.story_texts} />
              <div role="presentation" onPointerDown={zoneDown} onPointerUp={zoneUp} onPointerLeave={() => { window.clearTimeout(holdTimer.current); if (held.current) { setPaused(false); held.current = false; } }} className="absolute inset-0 z-10 touch-manipulation select-none">
              </div>
            </div>
            {viewingStory.link_url && (
              <button type="button" onClick={(e) => { e.stopPropagation(); setPaused(true); void openLink(viewingStory.link_url!); }}
                className="absolute left-1/2 top-[62%] z-20 flex max-w-[80%] -translate-x-1/2 items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-[#0866FF] shadow-xl">
                <Link2 className="h-4 w-4 shrink-0" /><span className="truncate">{viewingStory.link_url.replace(/^https:\/\/(www\.)?/, "").slice(0, 40)}</span>
              </button>
            )}
            {viewingStory.story_sticker && (
              <StickerView postId={viewingStory.id} sticker={viewingStory.story_sticker} mine={viewingStory.user_id === user?.id} onPause={setPaused}
                onAddYours={(s) => { setViewingStory(null); setPendingSticker(s); toast("Add yours: pick a photo or video"); fileRef.current?.click(); }} />
            )}
            <div className="absolute bottom-4 left-4 right-28 z-20 flex flex-col gap-2">
              {viewingStory.user_id === user?.id ? (
                <button type="button" onClick={() => { setViewersOpen(true); setPaused(true); }} className="flex w-fit items-center gap-1.5 rounded-full bg-background/80 px-3 py-1.5 text-sm font-medium text-foreground backdrop-blur-md">
                  <Eye className="h-4 w-4" />{viewers === null ? "Seen by…" : `Seen by ${viewers.length}`}
                </button>
              ) : (
              <div className="flex items-center gap-2">
                {["❤️", "😂", "😮", "🔥", "👏"].map((emoji) => (
                  <button key={emoji} type="button" aria-label={`React ${emoji}`} disabled={viewingStory.user_id === user?.id} onClick={() => void handleReaction(emoji)} className="rounded-full bg-background/70 px-2.5 py-1.5 text-lg backdrop-blur-md disabled:opacity-50">
                    {emoji}
                  </button>
                ))}
              </div>
              )}
              <div className="flex items-center gap-2">
                {viewingStory.user_id !== user?.id && (<>
                  <input value={replyText} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)} onChange={e => setReplyText(e.target.value)} onKeyDown={e => e.key === "Enter" && void sendReply()} placeholder={`Reply to ${viewingStory.display_name || "story"}…`} aria-label="Reply to story" maxLength={MAX_STORY_REPLY} className="min-w-0 flex-1 rounded-full bg-background/80 px-4 py-2 text-sm text-foreground outline-none backdrop-blur-md" />
                  <button type="button" aria-label="Send reply" disabled={!replyText.trim() || replySending} onClick={() => void sendReply()} className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-50"><Send className="h-4 w-4" /></button>
                </>)}
                <button type="button" aria-label="View comments" onClick={() => { setCommentsOpen(o => !o); setPaused(true); }} className="relative ml-auto flex h-9 w-9 items-center justify-center rounded-full bg-background/80 text-foreground"><MessageCircle className="h-4 w-4" />{storyComments.length > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1 text-[10px] text-primary-foreground">{storyComments.length}</span>}</button>
              </div>
            </div>
            {commentsOpen && (
              <div className="absolute inset-x-0 bottom-0 z-30 max-h-[55%] overflow-y-auto rounded-t-3xl bg-background/95 p-4 backdrop-blur-xl">
                <div className="mb-2 flex items-center justify-between"><span className="font-semibold text-foreground">Comments</span><button onClick={() => { setCommentsOpen(false); setPaused(false); }} aria-label="Close comments"><X className="h-5 w-5 text-foreground" /></button></div>
                {storyComments.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">No comments yet</p> : storyComments.map(c => (
                  <div key={c.id} className="flex items-start gap-2 py-1.5 text-sm"><span className="font-semibold text-foreground">{c.name}</span><span translate="no" className="flex-1 text-foreground/90">{c.content}</span>
                    {(c.user_id === user?.id || viewingStory.user_id === user?.id) && <button aria-label="Delete comment" onClick={async () => { await supabase.from("story_comments" as any).delete().eq("id", c.id); void loadStoryComments(viewingStory.id); }} className="text-xs text-muted-foreground">✕</button>}
                  </div>
                ))}
                <div className="sticky bottom-0 mt-2 flex items-center gap-2 bg-background/95 pt-2">
                  <input value={commentText} onChange={e => setCommentText(e.target.value)} onKeyDown={e => e.key === "Enter" && void sendStoryComment()} placeholder="Add a public comment…" aria-label="Add a comment" maxLength={500} className="min-w-0 flex-1 rounded-full bg-muted px-4 py-2 text-sm text-foreground outline-none" />
                  <button type="button" aria-label="Post comment" onClick={() => void sendStoryComment()} className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground"><Send className="h-4 w-4" /></button>
                </div>
              </div>
            )}
            {viewersOpen && (
              <div role="dialog" aria-label="Story viewers" className="absolute inset-x-0 bottom-0 z-30 max-h-[55%] overflow-y-auto rounded-t-3xl bg-background/95 p-4 backdrop-blur-xl">
                <div className="mb-2 flex items-center justify-between"><span className="font-semibold text-foreground">Seen by {viewers?.length ?? 0}</span><button onClick={() => { setViewersOpen(false); setPaused(false); }} aria-label="Close viewers"><X className="h-5 w-5 text-foreground" /></button></div>
                {!viewers?.length ? <p className="py-4 text-center text-sm text-muted-foreground">No views yet</p> : viewers.map(v => (
                  <button key={v.user_id} type="button" onClick={() => navigate(`/profile/${v.user_id}`)} className="flex w-full items-center gap-3 py-1.5 text-left">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-sm font-bold">{v.avatar_url ? <img src={v.avatar_url} alt="" className="h-full w-full object-cover" /> : v.name[0]?.toUpperCase()}</span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{v.name}</span>
                    <span className="text-xs text-muted-foreground">{new Date(v.viewed_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  </button>
                ))}
              </div>
            )}
            <Button variant="secondary" size="icon" aria-label="Previous story" onClick={back} className="absolute right-16 bottom-5 z-20"><ChevronLeft /></Button>
            <Button variant="secondary" size="icon" aria-label="Next story" onClick={advance} className="absolute right-4 bottom-5 z-20"><ChevronRight /></Button>
          </motion.div>
        )}
      </AnimatePresence>, document.body)}
    </>
  );
};

export default StoriesBar;
