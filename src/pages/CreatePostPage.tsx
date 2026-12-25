import { mediaStorage } from "@/lib/mediaStorage";
import ShareToPicker from "@/components/ShareToPicker";
import { crosspost, crosspostSummary, rememberPicks, targetKey, type ShareTarget } from "@/lib/accountsCenter";
import { checkAndSaveAi } from "@/lib/veripulse/check";
import DualCameraRecorder from "@/features/reels/DualCameraRecorder";
import PostAsPicker from "@/components/PostAsPicker";
import ComposerExtras, { EMPTY_EXTRAS, type ComposerExtrasValue } from "@/components/ComposerExtras";
import { usePremium } from "@/lib/premium";
import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  X,
  Image as ImageIcon,
  Film,
  Camera,
  Video as VideoIcon,
  RotateCcw,
  Sparkles,
  Sticker,
  Square,
  Circle,
  ZoomIn,
  Music2,
  Wand2,
  Music,
  Zap,
  ZapOff,
  Grid3x3,
  Columns2,
  Timer,
  SlidersHorizontal,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { useAuth } from "@/contexts/AuthContext";
import { aiCaptions, polishCaption, safetyNote } from "@/services/auroraChatAi";
import { suggestCaptions } from "@/utils/aiCaption";
import { readContentPrefs } from "@/components/SettingsExtras";
import { runInBackground } from "@/utils/backgroundUpload";
import { uploadVideoCover } from "@/utils/videoThumb";
import { toast } from "sonner";
import { CAMERA_CONSTRAINTS, VIDEO_BITRATE, pickVideoMime, videoExt, UPLOAD_CACHE, validateVideoFile, checkUploadable } from "@/utils/media";
import MediaEditor from "@/components/MediaEditor";
import FilterStrip from "@/components/FilterStrip";
import { bakeVideoFilter, compressVideo } from "@/utils/bakeVideo";
import { bakeMusic, markBaked } from "@/utils/bakeMusic";
import { captureVideoThumb } from "@/utils/videoThumb";
import MusicClipPicker from "@/components/MusicClipPicker";
import { playSong, seekMusic, stopMusic } from "@/services/MusicEngine";
import MusicPicker, { type PickedTrack } from "@/components/MusicPicker";
import { CrushLinkRow, rememberHandle, savedHandle } from "@/features/connect/CrushLink";
import { readWebShare, takeShare, type IncomingShare } from "@/features/connect/inbox";
import { captionFromQuery, crushLink, isHandle, STUDIO_STORE } from "@/features/connect/links";
import { editInStudio } from "@/features/connect/studio";
import { openLink } from "@/utils/openLink";

type Mode = "upload" | "camera";

// Quick visual templates (filter + sticker preset)
const TEMPLATES = [
  { name: "Birthday", filter: "saturate(1.4)", emoji: "🎂✨🎉" },
  { name: "Travel", filter: "saturate(1.2) contrast(1.1)", emoji: "✈️🌍📍" },
  { name: "Foodie", filter: "saturate(1.5) brightness(1.05)", emoji: "🍕🔥😋" },
  { name: "Gym", filter: "contrast(1.2) saturate(0.9)", emoji: "💪🔥" },
  { name: "Love", filter: "saturate(1.3) brightness(1.05)", emoji: "❤️💕" },
];

const STICKERS = ["❤️", "🔥", "✨", "😎", "💯", "🎉", "⭐", "🌟", "💫", "🚀", "🌈", "💖"];

interface Overlay {
  id: string;
  emoji: string;
  x: number; // percent
  y: number; // percent
}

const CreatePostPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [mode, setMode] = useState<Mode>(() => new URLSearchParams(window.location.search).get("camera") === "1" ? "camera" : "upload");
  const [textOnly, setTextOnly] = useState(false);
  const [caption, setCaption] = useState("");
  const [extras, setExtras] = useState<ComposerExtrasValue>(EMPTY_EXTRAS);
  // Post as yourself or as a group you're an admin of.
  const [postAs, setPostAs] = useState<string | null>(null);
  const [shareTo, setShareTo] = useState<ShareTarget[]>([]);
  const { level: premiumLevel } = usePremium();
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const aiCaptionsOn = readContentPrefs().aiCaptions;
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<"image" | "video">("image");
  const [uploading, setUploading] = useState(false);
  const [filterCss, setFilterCss] = useState("none");
  const [thumb, setThumb] = useState<string | null>(null);
  const [fullEditor, setFullEditor] = useState(false);
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [showStickers, setShowStickers] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [dualOpen, setDualOpen] = useState(false); // the page camera is released while Dual uses both cameras
  const [recording, setRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [aiZooming, setAiZooming] = useState(false);
  // Live AI ∞ zoom
  const [aiLive, setAiLive] = useState(true);
  const [aiFrame, setAiFrame] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [nativeZoomMax, setNativeZoomMax] = useState(1);
  const [track, setTrack] = useState<PickedTrack | null>(null);
  const [clip, setClip] = useState({ start: 0, len: 30 });
  const [musicOpen, setMusicOpen] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [timerSecs, setTimerSecs] = useState<0 | 3 | 10>(0);
  const [flash, setFlash] = useState(false);
  const [torchOk, setTorchOk] = useState(false);
  const [grid, setGrid] = useState(false);
  const [beauty, setBeauty] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const isAdult = false; // Primempire removed
  const [crushOn, setCrushOn] = useState(false);
  const [crushHandle, setCrushHandle] = useState(savedHandle);
  const [studioBusy, setStudioBusy] = useState<string | null>(null);
  /** The words that get posted: the caption, plus the Aurora Crush link when it is switched on. */
  const fullCaption = [caption.trim() && caption, crushOn && isHandle(crushHandle) && crushLink(crushHandle)].filter(Boolean).join("\n");

  /** Fills the form with what another app or a link handed over. The person still has to tap Share. */
  const applyShare = (share: IncomingShare) => {
    const f = share.file;
    const usable = f && /^(image|video)\//.test(f.type) ? f : null;
    if (f && !usable) toast.error("Only photos and videos can be added to a post.");
    const problem = usable?.type.startsWith("video") ? validateVideoFile(usable) : null;
    if (problem) toast.error(problem);
    if (usable && !problem) {
      setFile(usable);
      setPreview(URL.createObjectURL(usable));
      setMediaType(usable.type.startsWith("video") ? "video" : "image");
      setOverlays([]);
      setFilterCss("none");
    }
    if (share.text) setCaption((c) => (c.includes(share.text) ? c : [c.trim(), share.text].filter(Boolean).join("\n")));
    if ((usable && !problem) || share.text) {
      setMode("upload");
      setTextOnly(!usable || Boolean(problem));
      toast.success("Added from another app. Check it, then tap Share.");
    }
  };

  useEffect(() => {
    void (async () => {
      const query = new URLSearchParams(location.search);
      const fromWebApp = query.has("shared") ? await readWebShare() : null;
      const words = captionFromQuery(location.search);
      const waiting = takeShare();
      const share = fromWebApp ?? (words ? { text: words, file: null } : waiting);
      if (!share) return;
      applyShare(share);
      // Take the words out of the address so a refresh does not add them again.
      if (location.search) navigate("/create", { replace: true });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  const openStudio = async () => {
    if (!file || studioBusy) return;
    setStudioBusy("Preparing…");
    try {
      const result = await editInStudio(file, (percent) => setStudioBusy(`Preparing… ${percent}%`));
      if (result === "sent") toast.success("Opened in Aurora Studio. Export there, then choose Primegram to come back.");
      else if (result === "missing") toast.error("Aurora Studio isn't on this phone yet.", { action: { label: "Get it", onClick: () => void openLink(STUDIO_STORE) } });
      else if (result === "update") toast.info("Update Primegram to send videos straight to Aurora Studio.", { action: { label: "Get Studio", onClick: () => void openLink(STUDIO_STORE) } });
      else if (result === "unsupported") toast.info("Open this video from Aurora Studio on your Android phone.", { action: { label: "Get Studio", onClick: () => void openLink(STUDIO_STORE) } });
    } catch {
      toast.error("Couldn't send the video to Aurora Studio.");
    }
    setStudioBusy(null);
  };

  useEffect(() => {
    const state = location.state as { track?: PickedTrack; caption?: string } | null;
    if (state?.caption) setCaption((c) => (c.includes(state.caption!.trim()) ? c : state.caption + c));
    if (state?.track) {
      setTrack(state.track);
      toast.success(`Added "${state.track.title}" to your post`);
    }
  }, [location.state]);

  const fileRef = useRef<HTMLInputElement>(null);
  const videoStreamRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const previewRef = useRef<HTMLDivElement>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const aiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiInFlightRef = useRef(false);
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const recordingFrameRef = useRef<number>();
  const zoomRef = useRef(1);
  const filterRef = useRef("none");
  useEffect(() => {
    if (!preview || !file) { setThumb(null); return; }
    if (mediaType !== "video") { setThumb(preview); return; }
    let dead = false, url: string | null = null;
    void captureVideoThumb(file).then((b) => { if (b && !dead) { url = URL.createObjectURL(b); setThumb(url); } });
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [preview, file, mediaType]);

  // Start/stop camera
  useEffect(() => {
    if (mode !== "camera" || preview || dualOpen) return;
    let cancelled = false;

    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, ...CAMERA_CONSTRAINTS },
          audio: true,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoStreamRef.current) videoStreamRef.current.srcObject = stream;
        // Detect hardware (optical/sensor) zoom range
        const track = stream.getVideoTracks()[0];
        const caps: any = track.getCapabilities?.() ?? {};
        setNativeZoomMax(caps.zoom?.max ?? 1);
        setTorchOk(!!caps.torch);
        setFlash(false);
        setZoom(1);
      } catch (err) {
        toast.error("Camera access denied");
        setMode("upload");
      }
    };
    start();

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (recordingFrameRef.current) cancelAnimationFrame(recordingFrameRef.current);
    };
  }, [mode, facing, preview, dualOpen]);

  // ---- Infinite live zoom (1x → 500x) ----
  const MAX_ZOOM = 500;
  // Hardware zoom first, then digital crop for the rest
  const nativeZoom = Math.min(zoom, nativeZoomMax || 1);
  const digitalZoom = zoom / nativeZoom;
  zoomRef.current = digitalZoom;
  // Beauty = soft skin look layered over whichever filter is picked
  const camFilter = beauty ? `${filterCss === "none" ? "" : filterCss + " "}brightness(1.07) contrast(0.93) saturate(1.08) blur(0.4px)` : filterCss;
  filterRef.current = camFilter;

  // Flash = the phone's torch (back camera only)
  useEffect(() => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchOk) return;
    track.applyConstraints({ advanced: [{ torch: flash }] } as any).catch(() => {});
  }, [flash, torchOk]);

  // Push hardware zoom to the camera track when supported
  useEffect(() => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || (nativeZoomMax || 1) <= 1) return;
    track.applyConstraints({ advanced: [{ zoom: nativeZoom }] } as any).catch(() => {});
  }, [nativeZoom, nativeZoomMax]);

  // Crop the current camera frame at the active zoom level
  const captureCrop = (size = 768): string | null => {
    const v = videoStreamRef.current;
    const c = canvasRef.current;
    if (!v || !c || !v.videoWidth) return null;
    const z = Math.max(1, digitalZoom);
    const sw = v.videoWidth / z;
    const sh = v.videoHeight / z;
    const sx = (v.videoWidth - sw) / 2;
    const sy = (v.videoHeight - sh) / 2;
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, size, size);
    return c.toDataURL("image/jpeg", 0.82);
  };

  // Live AI reconstruction: as you keep zooming past what the lens can resolve,
  // the AI continuously repaints the frame so zoom feels infinite.
  useEffect(() => {
    if (mode !== "camera" || preview || !aiLive) {
      setAiFrame(null);
      return;
    }
    if (zoom < 6) {
      setAiFrame(null);
      return;
    }
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    aiTimerRef.current = setTimeout(async () => {
      if (aiInFlightRef.current) return;
      const dataUrl = captureCrop(640);
      if (!dataUrl) return;
      aiInFlightRef.current = true;
      setAiBusy(true);
      try {
        const { data, error } = await supabase.functions.invoke("ai-zoom", {
          body: {
            imageDataUrl: dataUrl,
            prompt: `This is a ${zoom.toFixed(0)}x digital zoom crop. Reconstruct it as a sharp, photorealistic image: recover fine texture, remove pixelation and noise, and invent plausible micro-detail consistent with the subject. Keep framing identical.`,
          },
        });
        if (error) throw error;
        if (data?.imageUrl) setAiFrame(data.imageUrl);
      } catch {
        /* silent — live enhancement is best-effort */
      } finally {
        aiInFlightRef.current = false;
        setAiBusy(false);
      }
    }, 450);
    return () => {
      if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    };
  }, [zoom, aiLive, mode, preview]);

  // Pinch + wheel zoom gestures
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 2) return;
    const [a, b] = [e.touches[0], e.touches[1]];
    pinchRef.current = { dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), zoom };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length !== 2 || !pinchRef.current) return;
    const [a, b] = [e.touches[0], e.touches[1]];
    const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const next = pinchRef.current.zoom * (d / pinchRef.current.dist);
    setZoom(Math.min(MAX_ZOOM, Math.max(1, next)));
  };
  const onTouchEnd = () => {
    pinchRef.current = null;
  };
  const onWheelZoom = (e: React.WheelEvent) => {
    e.preventDefault();
    setZoom((z) => Math.min(MAX_ZOOM, Math.max(1, z * (e.deltaY < 0 ? 1.12 : 1 / 1.12))));
  };


  // Aurora paints a picture from a description (free AI Horde network), which then becomes the post's photo
  const [aiPainting, setAiPainting] = useState<string | null>(null);
  const makeAiImage = async () => {
    const idea = window.prompt("Describe the image you want Aurora to create:");
    if (!idea?.trim()) return;
    setAiPainting("Starting…");
    try {
      const { paint } = await import("@/components/AuroraCreations");
      const blob = await paint(idea.trim(), Math.floor(Math.random() * 1e6), (n) => setAiPainting(n), new AbortController().signal);
      const f = new File([blob], `aurora-${Date.now()}.webp`, { type: blob.type || "image/webp" });
      setTextOnly(false); setFile(f); setPreview(URL.createObjectURL(f)); setMediaType("image");
      if (!caption.trim()) setCaption(`${idea.trim()} ✨ made with Aurora AI #AuroraArt`);
      toast.success("Your image is ready");
    } catch { toast.error("Aurora's painters are busy. Try again in a minute."); }
    setAiPainting(null);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.type.startsWith("video")) { const problem = validateVideoFile(f); if (problem) { toast.error(problem); e.target.value = ""; return; } }
    setFile(f);
    setPreview(URL.createObjectURL(f));
    setMediaType(f.type.startsWith("video") ? "video" : "image");
  };

  const snapPhoto = async () => {
    // If a live AI-reconstructed frame is on screen, capture that instead
    if (aiFrame) {
      try {
        const blob = await (await fetch(aiFrame)).blob();
        setFile(new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
        setPreview(URL.createObjectURL(blob));
        setMediaType("image");
        return;
      } catch {
        /* fall through to raw capture */
      }
    }
    if (!videoStreamRef.current || !canvasRef.current) return;
    const v = videoStreamRef.current;
    const c = canvasRef.current;
    // Honor digital zoom by cropping center
    const z = Math.max(1, digitalZoom);
    const sw = v.videoWidth / z;
    const sh = v.videoHeight / z;
    const sx = (v.videoWidth - sw) / 2;
    const sy = (v.videoHeight - sh) / 2;
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.filter = camFilter;
    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
    c.toBlob(
      (blob) => {
        if (!blob) return;
        const f = new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" });
        setFile(f);
        setPreview(URL.createObjectURL(blob));
        setMediaType("image");
        setFilterCss("none");
      },
      "image/jpeg",
      0.92,
    );
  };

  // Aurora zoom: snap the current frame and ask Aurora to sharpen it and recover detail
  const aiInfinityZoom = async () => {
    if (!videoStreamRef.current || !canvasRef.current) return;
    setAiZooming(true);
    try {
      const dataUrl = captureCrop(1024);
      if (!dataUrl) throw new Error("Camera not ready");
      toast.loading("Aurora is enhancing your zoom…", { id: "ai-zoom" });
      const { data, error } = await supabase.functions.invoke("ai-zoom", {
        body: { imageDataUrl: dataUrl },
      });
      if (error) {
        // Show Aurora's own message (for example "not set up yet") instead of a generic status-code error.
        const details = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
        throw new Error(details?.error || "Aurora couldn't enhance this shot. Try again.");
      }
      if (!data?.imageUrl) throw new Error("No image returned");

      // Convert returned data URL to File
      const res = await fetch(data.imageUrl);
      const blob = await res.blob();
      const f = new File([blob], `ai-zoom-${Date.now()}.jpg`, { type: "image/jpeg" });
      setFile(f);
      setPreview(URL.createObjectURL(blob));
      setMediaType("image");
      toast.success("Aurora zoom complete ✨", { id: "ai-zoom" });
    } catch (e: any) {
      toast.error(e.message || "Aurora zoom failed", { id: "ai-zoom" });
    } finally {
      setAiZooming(false);
    }
  };

  const toggleRecord = () => {
    if (recording) {
      recorderRef.current?.stop();
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      setRecording(false);
      return;
    }
    if (!streamRef.current) return;
    if (typeof MediaRecorder === "undefined") { toast.error("Video recording is not supported in this browser."); return; }
    chunksRef.current = [];
    const mime = pickVideoMime();
    let captureStream = streamRef.current;
    const video = videoStreamRef.current;
    if (video?.videoWidth) {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (ctx && typeof canvas.captureStream === "function") {
        const paint = () => {
          const scale = Math.max(1, zoomRef.current);
          const width = video.videoWidth / scale;
          const height = video.videoHeight / scale;
          ctx.filter = filterRef.current;
          ctx.drawImage(video, (video.videoWidth - width) / 2, (video.videoHeight - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
          recordingFrameRef.current = requestAnimationFrame(paint);
        };
        paint();
        captureStream = canvas.captureStream(30);
        // with a song selected the mic is left out (the song plays from the speaker and is attached to the post instead)
        if (!track) streamRef.current.getAudioTracks().forEach(t => captureStream.addTrack(t));
      }
    }
    if (track && captureStream.getAudioTracks().length) captureStream = new MediaStream(captureStream.getVideoTracks());
    if (track) { void playSong(track.title, track.artist, track.artUrl ?? null, `cam|${track.title}`).then(() => { if (clip.start > 0) seekMusic(clip.start); }); }
    const rec = new MediaRecorder(captureStream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: VIDEO_BITRATE, audioBitsPerSecond: 128000 });
    rec.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);
    rec.onstop = () => {
      if (track) stopMusic();
      if (recordingFrameRef.current) cancelAnimationFrame(recordingFrameRef.current);
      if (captureStream !== streamRef.current) captureStream.getVideoTracks().forEach(track => track.stop());
      const type = rec.mimeType || mime || "video/webm";
      const blob = new Blob(chunksRef.current, { type });
      const f = new File([blob], `video-${Date.now()}.${videoExt(type)}`, { type });
      setFile(f);
      setPreview(URL.createObjectURL(blob));
      setMediaType("video");
      if (captureStream !== streamRef.current) setFilterCss("none");
      setRecordSecs(0);
    };
    rec.start();
    recorderRef.current = rec;
    setRecording(true);
    setRecordSecs(0);
    recordTimerRef.current = setInterval(() => setRecordSecs((s) => s + 1), 1000);
  };

  const startCountdown = () => {
    let n = timerSecs; setCountdown(n);
    const id = window.setInterval(() => { n -= 1; setCountdown(n); if (n <= 0) { window.clearInterval(id); toggleRecord(); } }, 1000);
  };

  const addSticker = (emoji: string) => {
    setOverlays((prev) => [
      ...prev,
      { id: `${Date.now()}-${Math.random()}`, emoji, x: 50, y: 50 },
    ]);
    setShowStickers(false);
  };

  // Bake filter + overlays into the final image before uploading
  const bakeImage = async (src: File): Promise<File> => {
    if (mediaType !== "image" || (filterCss === "none" && overlays.length === 0)) return src;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = URL.createObjectURL(src);
    });
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d");
    if (!ctx) return src;
    ctx.filter = filterCss;
    ctx.drawImage(img, 0, 0);
    // Reset filter for overlays
    ctx.filter = "none";
    const fontSize = Math.round(c.width * 0.12);
    ctx.font = `${fontSize}px serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    overlays.forEach((o) => {
      ctx.fillText(o.emoji, (o.x / 100) * c.width, (o.y / 100) * c.height);
    });
    return await new Promise<File>((resolve, reject) =>
      c.toBlob(
        (b) => {
          if (!b) { reject(new Error("Could not prepare your photo.")); return; }
          resolve(new File([b], `edited-${Date.now()}.jpg`, { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.92,
      ),
    );
  };

  // Only plain public posts go to other apps.
  const shareBlock = postAs ? "Group posts stay in the group" : extras.scheduleAt ? "Scheduled posts aren't shared to other apps" : extras.sensitivity > 0 ? "Sensitive posts stay on Primegram X" : null;

  const handlePost = async () => {
    if (crushOn && !isHandle(crushHandle)) {
      toast.error("Type your Aurora Crush name, or switch the link off.");
      return;
    }
    if (!user || (!file && !fullCaption)) {
      toast.error("Add a photo, video, or some text first");
      return;
    }
    let scheduledFor: string | null = null;
    if (extras.scheduleAt && premiumLevel >= 2) {
      const at = new Date(extras.scheduleAt);
      if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 2 * 60000) { toast.error("Pick a time at least a few minutes from now"); return; }
      if (at.getTime() > Date.now() + 30 * 86400000) { toast.error("You can schedule up to 30 days ahead"); return; }
      scheduledFor = at.toISOString();
    }
    if (crushOn) rememberHandle(crushHandle);
    // Aurora's gentle safety check on the caption (never blocks, only asks)
    const note = caption.trim() ? await safetyNote(caption) : null;
    if (note && !window.confirm(`Aurora thinks this caption may hurt someone: ${note}.\n\nPost it anyway?`)) return;
    // Snapshot everything, then upload in the background so the person can keep using the app.
    const snap = { file, caption: fullCaption, track, clip, isAdult, mediaType: mediaType as "image" | "video", uid: user.id, filter: filterCss, extras, scheduledFor, groupId: postAs, shareTo: shareBlock ? [] : shareTo };
    if (!shareBlock) rememberPicks(shareTo.map(targetKey));
    const hadMedia = Boolean(file);
    setUploading(true);
    runInBackground(snap.mediaType === "video" ? "Uploading your video" : "Sharing your post", async (progress) => {
      let publicUrl: string | null = null;
      let thumbnailUrl: string | null = null;
      let songBaked = false;
      if (snap.file) {
        let finalFile = await bakeImage(snap.file);
        // Lock the song into the post itself (a photo with a song becomes a short video, like Instagram).
        if (snap.track?.streamUrl) {
          progress("Adding your song…");
          const withSong = await bakeMusic(finalFile, snap.mediaType, { url: snap.track.streamUrl, start: snap.clip.start, len: snap.clip.len }, (p) => progress(`Adding your song… ${p}%`), { css: snap.mediaType === "video" ? snap.filter : "none" });
          if (withSong) { finalFile = withSong; snap.mediaType = "video"; snap.filter = "none"; songBaked = true; }
        }
        if (snap.mediaType === "video" && snap.filter !== "none") {
          progress("Applying filter…");
          finalFile = await bakeVideoFilter(finalFile, snap.filter, (p) => progress(`Applying filter… ${p}%`));
        }
        if (snap.mediaType === "video") {
          progress("Optimizing video…");
          finalFile = await compressVideo(finalFile, (p) => progress(`Optimizing video… ${p}%`));
        }
        const ext = finalFile.name.split(".").pop();
        const path = `${snap.uid}/${Date.now()}.${ext}`;
        if (snap.mediaType === "video") {
          const verdict = await checkUploadable(finalFile);
          if (verdict.error) throw new Error(verdict.error);
          if (verdict.warn) toast.info(verdict.warn);
          progress("Preparing cover…");
          thumbnailUrl = await uploadVideoCover(snap.uid, finalFile);
          progress("Uploading video…");
        }
        const { error: uploadErr } = await mediaStorage.upload(path, finalFile, { cacheControl: UPLOAD_CACHE, onProgress: progress, compressed: snap.mediaType === "video" });
        if (uploadErr) throw uploadErr;
        publicUrl = mediaStorage.getPublicUrl(path).data.publicUrl;
      }
      const { data: created, error } = await supabase.from("posts").insert({
        user_id: snap.uid,
        caption: snap.caption || null,
        media_url: publicUrl,
        media_type: snap.file ? snap.mediaType : "text",
        music_title: snap.track?.title ?? null,
        music_artist: snap.track?.artist ?? null,
        music_art_url: snap.track?.artUrl ?? null,
        music_url: songBaked ? markBaked(snap.track?.streamUrl) : snap.track?.streamUrl ?? null,
        music_youtube_id: snap.track?.youtubeId ?? null,
        ...(snap.track ? { music_start: snap.clip.start, music_len: snap.clip.len } : {}),
        is_adult: snap.isAdult,
        thumbnail_url: thumbnailUrl,
        location: snap.extras.location.trim() || null,
        hide_likes: snap.extras.hideLikes,
        ...(snap.groupId ? { group_id: snap.groupId } : {}),
        allow_comments: !snap.extras.commentsOff,
        sensitivity: snap.extras.sensitivity,
        ...(snap.file && snap.extras.altText.trim() ? { alt_text: snap.extras.altText.trim() } : {}),
        ...(snap.scheduledFor ? { created_at: snap.scheduledFor } : {}),
      } as any).select("id").single();
      if (error) throw error;
      // VeriPulse AI label: checks the original photo/video on this phone, after the post is up.
      if (snap.file) checkAndSaveAi("post", created?.id, [snap.file]);
      if (snap.extras.tags.length && created?.id) {
        const { error: tagError } = await supabase.from("post_tags").insert(snap.extras.tags.map((t) => ({ post_id: created.id, user_id: t.user_id })));
        if (tagError) toast.error("Your post is up, but some people couldn't be tagged (their settings may not allow it).");
      }
      if (created?.id && (snap.extras.collabs.length || snap.extras.products.length)) {
        const db = supabase.from.bind(supabase) as unknown as (t: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
        if (snap.extras.collabs.length) {
          const { error: cErr } = await db("post_collaborators").insert(snap.extras.collabs.map((c) => ({ post_id: created.id, user_id: c.user_id })));
          if (cErr) toast.error("Your post is up, but a collaborator invite couldn't be sent.");
        }
        if (snap.extras.products.length) {
          const { error: pErr } = await db("post_products").insert(snap.extras.products.map((id) => ({ post_id: created.id, product_id: id })));
          if (pErr) toast.error("Your post is up, but the products couldn't be tagged.");
        }
      }
      if (created?.id && snap.shareTo.length) {
        // Accounts Center: the server copies this post to the ticked apps as each account's own post.
        const sum = crosspostSummary(await crosspost(created.id, snap.shareTo));
        if (sum.ok) toast.success(sum.ok);
        if (sum.failed) toast.error(sum.failed);
      }
      window.dispatchEvent(new Event("prime:posted"));
      if (snap.scheduledFor) toast.success(`Scheduled for ${new Date(snap.scheduledFor).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`);
    });
    setUploading(false);
    if (hadMedia) toast.info("Uploading in the background — you can keep browsing");
    navigate("/");
  };

  const resetMedia = () => {
    setFile(null);
    setPreview(null);
    setOverlays([]);
    setFilterCss("none");
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="liquid-glass-elevated safe-area-top">
        <div className="flex items-center gap-3 px-5 py-4 relative z-10">
          <button onClick={() => navigate(-1)} className="depth-press">
            <ArrowLeft className="w-5 h-5 text-foreground" />
          </button>
          <span className="text-headline text-foreground text-base flex-1">New Post</span>
          <button
            onClick={handlePost}
            disabled={uploading || (!file && !fullCaption)}
            className="depth-press px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50"
          >
            {uploading ? "..." : "Share"}
          </button>
        </div>

        {/* Mode toggle */}
        {!preview && (
          <div className="px-5 pb-3 flex gap-2 relative z-10">
            {(["camera", "upload"] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => { setTextOnly(false); setMode(m); }}
                className={`depth-press flex-1 py-2 rounded-xl text-sm font-medium flex items-center justify-center gap-2 ${
                  mode === m ? "bg-primary text-primary-foreground" : "liquid-glass text-foreground"
                }`}
              >
                {m === "camera" ? <Camera className="w-4 h-4" /> : <ImageIcon className="w-4 h-4" />}
                {m === "camera" ? "Camera" : "Library"}
              </button>
            ))}
          </div>
        )}
        {!preview && mode === "upload" && (
          <div className="px-5 pb-3">
            <button
              onClick={() => {
                setTextOnly((current) => !current);
                setFile(null);
                setPreview(null);
              }}
              aria-pressed={textOnly}
              className={`depth-press w-full rounded-xl py-2 text-sm font-medium ${
                textOnly ? "bg-primary text-primary-foreground" : "liquid-glass text-foreground"
              }`}
            >
              {textOnly ? "Text-only post selected" : "Create a text-only post"}
            </button>
            <button
              onClick={() => void makeAiImage()}
              disabled={aiPainting !== null}
              className="depth-press mt-2 w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 py-2 text-sm font-semibold text-white disabled:opacity-70"
            >
              {aiPainting ?? "🎨 Create an image with Aurora"}
            </button>
          </div>
        )}
      </div>

      <canvas ref={canvasRef} className="hidden" />
      {dualOpen && (
        <DualCameraRecorder onClose={() => setDualOpen(false)} onDone={(f) => {
          setDualOpen(false); setFile(f); setPreview(URL.createObjectURL(f)); setMediaType("video");
        }} />
      )}
      <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={handleFile} />
      {fullEditor && file && <MediaEditor files={[file]} mode="post" groupId={postAs} shareTo={shareBlock ? [] : shareTo} onClose={() => { setFullEditor(false); resetMedia(); }} />}

      <div className="p-5 space-y-4">
        {/* PREVIEW MODE */}
        {preview || textOnly ? (
          <>
            {preview && <>
            <div
              ref={previewRef}
              className="relative liquid-glass rounded-2xl overflow-hidden flex items-center justify-center bg-black"
              style={{ filter: filterCss }}
            >
              {mediaType === "video" ? (
                <video src={preview} className="w-full max-h-[70vh] object-contain" controls playsInline />
              ) : (
                <img src={preview} className="w-full max-h-[70vh] object-contain" alt="Preview" />
              )}
              {/* Overlays (only on image) */}
              {mediaType === "image" &&
                overlays.map((o) => (
                  <div
                    key={o.id}
                    onClick={() => setOverlays((prev) => prev.filter((x) => x.id !== o.id))}
                    className="absolute text-5xl select-none cursor-pointer"
                    style={{ left: `${o.x}%`, top: `${o.y}%`, transform: "translate(-50%,-50%)", filter: "none" }}
                    title="Tap to remove"
                  >
                    {o.emoji}
                  </div>
                ))}
              <button
                onClick={resetMedia}
                className="absolute top-3 right-3 w-8 h-8 rounded-full bg-background/80 flex items-center justify-center"
                style={{ filter: "none" }}
              >
                <X className="w-4 h-4 text-foreground" />
              </button>
            </div>

            {file && (
              <button onClick={() => setFullEditor(true)} className="depth-press flex w-full items-center justify-center gap-2 rounded-xl bg-primary/15 py-2.5 text-sm font-semibold text-primary">
                <Sparkles className="w-4 h-4" /> Open full editor (trim, auto-cut, music…)
              </button>
            )}
            {file && mediaType === "video" && (
              <button onClick={() => void openStudio()} disabled={studioBusy !== null} className="depth-press flex w-full items-center justify-center gap-2 rounded-xl liquid-glass py-2.5 text-sm font-semibold text-foreground disabled:opacity-60">
                <Film className="w-4 h-4 text-primary" /> {studioBusy ?? "Edit in Aurora Studio"}
              </button>
            )}
            {/* Filters scroller */}
            <div className="space-y-2">
              <p className="text-caption text-muted-foreground flex items-center gap-1.5">
                <Sparkles className="w-3 h-3" /> Effects
              </p>
              <FilterStrip value={filterCss} onChange={setFilterCss} thumb={thumb} />
            </div>

            {/* Templates */}
            <div className="space-y-2">
              <p className="text-caption text-muted-foreground">Templates</p>
              <div className="flex gap-2 overflow-x-auto scrollbar-none pb-1">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.name}
                    onClick={() => {
                      setFilterCss(t.filter);
                      [...t.emoji].forEach((e, i) =>
                        setOverlays((prev) => [
                          ...prev,
                          { id: `${Date.now()}-${i}`, emoji: e, x: 20 + i * 15, y: 20 + i * 10 },
                        ]),
                      );
                    }}
                    className="depth-press flex-shrink-0 liquid-glass rounded-xl px-3 py-2 text-xs font-medium text-foreground"
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Stickers */}
            {mediaType === "image" && (
              <div>
                <button
                  onClick={() => setShowStickers((s) => !s)}
                  className="depth-press w-full liquid-glass rounded-xl py-2 text-xs font-medium text-foreground flex items-center justify-center gap-2"
                >
                  <Sticker className="w-4 h-4" /> Stickers
                </button>
                <AnimatePresence>
                  {showStickers && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="grid grid-cols-6 gap-2 mt-2">
                        {STICKERS.map((e) => (
                          <button
                            key={e}
                            onClick={() => addSticker(e)}
                            className="depth-press liquid-glass rounded-xl py-2 text-2xl"
                          >
                            {e}
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
            </>}

            <div className="liquid-glass rounded-2xl p-4 relative z-10">
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder={textOnly ? "Write something to share..." : "Write a caption..."}
                className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none resize-none h-24"
              />
              {aiCaptionsOn && (
                <div className="mt-2 border-t border-white/10 pt-2">
                  <button type="button" disabled={suggesting} onClick={async () => {
                    setSuggesting(true);
                    // Aurora looks at the actual photo / video frame; built-in ideas only if the AI can't be reached
                    try { const c = await aiCaptions({ file: file ?? null, hint: caption, music: track?.title }); if (c.length) setSuggestions(c); else throw new Error("empty"); }
                    catch { const r = await suggestCaptions({ mediaType: file ? mediaType : "text", music: track?.title, hint: caption }); setSuggestions(r.captions); }
                    setSuggesting(false);
                  }} className="depth-press rounded-full bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary disabled:opacity-60">
                    {suggesting ? "Aurora is looking…" : file ? "✨ Caption from my photo" : "✨ Suggest caption"}
                  </button>
                  {caption.trim().length > 3 && (
                    <button type="button" disabled={suggesting} onClick={async () => {
                      setSuggesting(true);
                      try { const t = await polishCaption(caption); if (t) setCaption(t); } catch { toast.error("Aurora couldn't polish it right now"); }
                      setSuggesting(false);
                    }} className="depth-press ml-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold disabled:opacity-60">🪄 Polish my caption</button>
                  )}
                  <div className="mt-2 flex flex-col gap-1.5">
                    {suggestions.map(c => <button key={c} type="button" onClick={() => { setCaption(c); setSuggestions([]); }} className="rounded-xl bg-secondary/50 px-3 py-2 text-left text-xs text-foreground">{c}</button>)}
                  </div>
                </div>
              )}
            </div>

            <PostAsPicker value={postAs} onChange={setPostAs} me={{ name: user?.user_metadata?.full_name || "You", avatar: user?.user_metadata?.avatar_url }} />
            <ShareToPicker disabledReason={shareBlock} onChange={setShareTo} />

            <ComposerExtras value={extras} onChange={setExtras} hasMedia={!!file} me={user?.id} canSchedule={premiumLevel >= 2} onLockedSchedule={() => navigate("/extreme?tab=verified")} />

            {/* Background track + Primempire flag */}
            <div className="flex items-center gap-2 relative z-10">
              <button
                onClick={() => setMusicOpen(true)}
                className="depth-press flex-1 py-2.5 rounded-xl liquid-glass text-sm font-medium text-foreground flex items-center justify-center gap-2"
              >
                <Music className="w-4 h-4 text-primary" />
                {track ? "Change Track" : "Add Background Track"}
              </button>
            </div>
            {track && (
              <div className="liquid-glass rounded-xl px-3 py-2 flex items-center gap-2 relative z-10">
                <Music className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="text-xs text-foreground truncate flex-1">
                  {track.title} — {track.artist}
                </span>
                <button onClick={() => { setTrack(null); setClip({ start: 0, len: 30 }); }} aria-label="Remove track">
                  <X className="w-3.5 h-3.5 text-muted-foreground" />
                </button>
              </div>
            )}
            {track && <MusicClipPicker track={track} start={clip.start} len={clip.len} onChange={(start, len) => setClip({ start, len })} />}
            <CrushLinkRow on={crushOn} handle={crushHandle} onToggle={setCrushOn} onHandle={setCrushHandle} />
          </>
        ) : mode === "camera" ? (
          <div className="fixed inset-0 z-50 overflow-hidden bg-black">
            <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/35 to-transparent p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
              <button
                onClick={() => navigate(-1)}
                className="depth-press w-9 h-9 flex items-center justify-center drop-shadow-[0_1px_3px_rgba(0,0,0,.8)]"
                aria-label="Close camera"
              >
                <X className="w-6 h-6 text-white" />
              </button>
              <button onClick={() => setMusicOpen(true)} disabled={recording} className="flex min-w-0 max-w-[55%] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,.9)] disabled:opacity-60" aria-label="Add music">
                <Music2 className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{track ? `${track.title} · ${track.artist}` : "Add music"}</span>
              </button>
              <button
                onClick={() => setMode("upload")}
                className="depth-press px-3 py-1.5 text-white text-xs font-semibold drop-shadow-[0_1px_3px_rgba(0,0,0,.9)]"
              >
                Library
              </button>
            </div>

            {/* Capture controls */}
            <div
              className="absolute inset-0 overflow-hidden bg-black touch-none"
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
              onWheel={onWheelZoom}
            >
              <video
                ref={videoStreamRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${facing === "user" ? "mirror" : ""}`}
                style={{
                  filter: camFilter,
                  transform: `scale(${digitalZoom})`,
                  transformOrigin: "center",
                }}
              />
              {/* Live AI-reconstructed frame layered on top past optical limits */}
              <AnimatePresence>
                {aiFrame && (
                  <motion.img
                    key={aiFrame}
                    src={aiFrame}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.35 }}
                    className="absolute inset-0 w-full h-full object-cover"
                    style={{ filter: filterCss }}
                    alt="AI reconstructed zoom frame"
                  />
                )}
              </AnimatePresence>
              {recording && (
                <div className="absolute top-16 left-3 flex items-center gap-1.5 bg-destructive/90 text-white text-xs font-semibold px-2 py-1 rounded-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  REC {Math.floor(recordSecs / 60)}:{(recordSecs % 60).toString().padStart(2, "0")}
                </div>
              )}
              {zoom > 1 && (
                <div className="absolute top-16 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/40 text-xs font-semibold text-white">
                  {zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}x
                  {zoom >= 6 && aiLive && (
                    <span className="flex items-center gap-1 text-primary">
                      <span
                        className={`w-1.5 h-1.5 rounded-full bg-primary ${aiBusy ? "animate-pulse" : ""}`}
                      />
                      Aurora ∞
                    </span>
                  )}
                </div>
              )}
              {/* Quick zoom stops */}
              <div className="absolute bottom-[15rem] left-1/2 -translate-x-1/2 flex items-center gap-1.5">
                {[1, 5, 25, 100, 500].map((z) => (
                  <button
                    key={z}
                    onClick={() => setZoom(z)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                      Math.round(zoom) === z
                        ? "bg-white text-black"
                        : "text-white drop-shadow-[0_1px_3px_rgba(0,0,0,.9)]"
                    }`}
                  >
                    {z}x
                  </button>
                ))}
              </div>
              {grid && <div className="pointer-events-none absolute inset-0 z-10"><div className="absolute inset-y-0 left-1/3 w-px bg-white/35" /><div className="absolute inset-y-0 left-2/3 w-px bg-white/35" /><div className="absolute inset-x-0 top-1/3 h-px bg-white/35" /><div className="absolute inset-x-0 top-2/3 h-px bg-white/35" /></div>}
              {/* Right sidebar: tools */}
              <div className="absolute right-2 top-16 z-20 flex flex-col items-center gap-4 drop-shadow-[0_1px_3px_rgba(0,0,0,.9)]">
                {([
                  { key: "flip", label: "Flip", icon: RotateCcw, on: false, onClick: () => setFacing((f) => (f === "user" ? "environment" : "user")), show: true },
                  { key: "dual", label: "Dual", icon: Columns2, on: false, onClick: () => setDualOpen(true), show: !recording },
                  { key: "flash", label: "Flash", icon: flash ? Zap : ZapOff, on: flash, onClick: () => setFlash((v) => !v), show: torchOk },
                  { key: "timer", label: timerSecs ? `${timerSecs}s` : "Timer", icon: Timer, on: timerSecs > 0, onClick: () => setTimerSecs((t) => (t === 0 ? 3 : t === 3 ? 10 : 0)), show: !recording },
                  { key: "filters", label: "Filters", icon: Sparkles, on: showFilters, onClick: () => setShowFilters((v) => !v), show: true },
                  { key: "beauty", label: "Beauty", icon: Wand2, on: beauty, onClick: () => setBeauty((v) => !v), show: true },
                  { key: "grid", label: "Grid", icon: Grid3x3, on: grid, onClick: () => setGrid((v) => !v), show: true },
                  { key: "zoom", label: "Zoom", icon: ZoomIn, on: showTools, onClick: () => setShowTools((v) => !v), show: true },
                ]).filter((t) => t.show).map((t) => (
                  <button key={t.key} onClick={t.onClick} aria-label={t.label} aria-pressed={t.on} className="flex flex-col items-center gap-0.5 active:scale-90">
                    <t.icon className={`h-6 w-6 ${t.on ? "text-amber-300" : "text-white"}`} />
                    <span className={`text-[10px] font-semibold ${t.on ? "text-amber-300" : "text-white"}`}>{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="absolute inset-x-0 bottom-0 z-20 max-h-[70vh] space-y-2 overflow-y-auto bg-gradient-to-t from-black/60 to-transparent p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {showTools && <div className="liquid-glass rounded-2xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <ZoomIn className="w-4 h-4 text-primary" />
                <span className="text-caption text-muted-foreground flex-1">
                  Zoom · {zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}x / {MAX_ZOOM}x
                  {nativeZoomMax > 1 && ` · lens ${nativeZoom.toFixed(1)}x`}
                </span>
                <button
                  onClick={() => setAiLive((v) => !v)}
                  className={`depth-press flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold ${
                    aiLive
                      ? "bg-gradient-to-r from-primary to-primary/70 text-primary-foreground"
                      : "liquid-glass-subtle text-foreground"
                  }`}
                >
                  <Wand2 className="w-3 h-3" />
                  Live AI ∞ {aiLive ? "On" : "Off"}
                </button>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.001"
                value={Math.log(zoom) / Math.log(MAX_ZOOM)}
                onChange={(e) =>
                  setZoom(Math.pow(MAX_ZOOM, parseFloat(e.target.value)))
                }
                className="w-full accent-primary"
                aria-label="Camera zoom"
              />
              <p className="text-[10px] text-muted-foreground">
                Pinch or scroll to zoom. Past {6}x Aurora keeps repainting the frame live so zoom
                stays sharp all the way to {MAX_ZOOM}x.
              </p>
              <button
                onClick={aiInfinityZoom}
                disabled={aiZooming}
                className="depth-press w-full py-2 rounded-xl liquid-glass-subtle text-foreground text-xs font-semibold disabled:opacity-40"
              >
                {aiZooming ? "Aurora is enhancing…" : "Capture max-detail Aurora shot"}
              </button>
            </div>}


            {showFilters && <FilterStrip value={filterCss} onChange={setFilterCss} />}

            {/* Capture controls */}
            <div className="flex items-center justify-center gap-6 pt-2">
              <button
                onClick={snapPhoto}
                disabled={recording}
                className="depth-press flex h-12 w-12 items-center justify-center rounded-full border-2 border-white/90 disabled:opacity-40"
                aria-label="Take photo"
              >
                <span className="h-8 w-8 rounded-full bg-white/90" />
              </button>
              <button
                onClick={() => { if (recording || !timerSecs) toggleRecord(); else startCountdown(); }}
                className={`depth-press w-20 h-20 rounded-full flex items-center justify-center border-4 ${
                  recording ? "border-destructive bg-destructive" : "border-white bg-white/20"
                }`}
                aria-label="Record video"
              >
                {recording ? (
                  <Square className="w-7 h-7 text-white" fill="white" />
                ) : (
                  <Circle className="w-10 h-10 text-white" fill="white" />
                )}
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                className="depth-press flex h-12 w-12 items-center justify-center drop-shadow-[0_1px_3px_rgba(0,0,0,.9)]"
                aria-label="Pick from library"
              >
                <ImageIcon className="h-7 w-7 text-white" />
              </button>
            </div>
            </div>
            {countdown > 0 && <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/30 text-8xl font-black text-white">{countdown}</div>}
          </div>
        ) : (
          // UPLOAD MODE
          <button
            onClick={() => fileRef.current?.click()}
            className="depth-press w-full aspect-square rounded-2xl liquid-glass flex flex-col items-center justify-center gap-3 relative z-10"
          >
            <div className="flex gap-3">
              <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center">
                <ImageIcon className="w-7 h-7 text-primary" />
              </div>
              <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center">
                <Film className="w-7 h-7 text-primary" />
              </div>
            </div>
            <span className="text-sm text-muted-foreground">Tap to select photo or video</span>
          </button>
        )}
      </div>

      {/* AI ∞ Zoom fullscreen processing overlay */}
      <AnimatePresence>
        {aiZooming && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] lg-scrim backdrop-blur-2xl flex flex-col items-center justify-center"
          >
            <motion.div
              animate={{ scale: [1, 1.15, 1], rotate: [0, 180, 360] }}
              transition={{ duration: 2.5, repeat: Infinity, ease: "linear" }}
              className="w-32 h-32 rounded-full"
              style={{
                background:
                  "conic-gradient(from 0deg, #ff3c3c, #3c8cff, #3cff8c, #ff3c3c)",
                filter: "blur(8px)",
              }}
            />
            <p className="mt-6 text-headline text-foreground text-lg">AI ∞ Zoom</p>
            <p className="text-caption text-muted-foreground">Enhancing details in realtime…</p>
          </motion.div>
        )}
      </AnimatePresence>

      <MusicPicker open={musicOpen} onClose={() => setMusicOpen(false)} onPick={setTrack} />
    </div>
  );
};

export default CreatePostPage;
