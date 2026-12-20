import { useEffect, useRef, useState } from "react";
import { Film, ImagePlus, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MAX_COVER_SECONDS, MAX_SOURCE_BYTES, prefersStillCover } from "@/features/profile/videoCover";

type Props = {
  /** Cover photo. */
  url?: string | null;
  /** Video cover (Premium Pro and up). Only pass it when the owner's plan still covers it. */
  videoUrl?: string | null;
  /** Still from the video cover, shown while it loads and to people saving data. */
  posterUrl?: string | null;
  /** Owner only: a cover photo was picked. */
  onPick?: (f: File) => void;
  /** Owner only: a video was picked for the cover. */
  onPickVideo?: (f: File) => void;
  /** Owner only: whether their plan includes video covers. When false, choosing Video calls onLocked instead. */
  videoAllowed?: boolean;
  onLocked?: () => void;
  /** Owner only: takes the video cover off (the photo cover, if any, shows again). */
  onRemoveVideo?: () => void;
  height?: number;
};

/** A silent looping cover clip that only plays while it's on screen and the app is open. */
const CoverVideo = ({ src, poster, onFail }: { src: string; poster?: string | null; onFail: () => void }) => {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    let visible = true;
    const sync = () => { if (visible && document.visibilityState === "visible") void v.play()?.catch(() => undefined); else v.pause(); };
    const io = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }, { threshold: 0.05 })
      : null;
    io?.observe(v);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => { io?.disconnect(); document.removeEventListener("visibilitychange", sync); };
  }, [src]);
  return (
    <video
      ref={ref} src={src} poster={poster ?? undefined}
      muted autoPlay loop playsInline preload="metadata" disablePictureInPicture disableRemotePlayback
      onError={onFail}
      className="h-full w-full object-cover"
      data-testid="cover-video"
    />
  );
};

/** Cover photo or video behind a profile header. It fades into the page so the stats and Follow / Message buttons sit on top of it. */
const ProfileCover = ({ url, videoUrl, posterUrl, onPick, onPickVideo, videoAllowed, onLocked, onRemoveVideo, height = 230 }: Props) => {
  const photoRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  // Viewers who asked for less motion or less data get the still instead of the clip.
  const [still] = useState(prefersStillCover);
  useEffect(() => setVideoFailed(false), [videoUrl]);
  const fade = "linear-gradient(to bottom, #000 0%, #000 35%, rgba(0,0,0,.55) 70%, transparent 100%)";
  const playVideo = !!videoUrl && !videoFailed && !still;
  const image = playVideo ? null : (videoUrl && posterUrl && !videoFailed ? posterUrl : url);
  const hasCover = playVideo || !!image;
  const btn = "absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md";
  return (
    <>
      {hasCover && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-0 overflow-hidden" style={{ height, WebkitMaskImage: fade, maskImage: fade }}>
          {playVideo
            ? <CoverVideo src={videoUrl!} poster={posterUrl || url} onFail={() => setVideoFailed(true)} />
            : <img src={image!} alt="" className="h-full w-full object-cover" />}
          <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-background/40" />
        </div>
      )}
      {onPick && (
        <>
          <input ref={photoRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPick(f); }} />
          {onPickVideo && (
            <input ref={videoRef} type="file" accept="video/*" className="hidden" data-testid="cover-video-input" onChange={(e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (!f) return;
              if (f.size > MAX_SOURCE_BYTES) { toast.error("That video is too big to open here. Try a shorter one."); return; }
              onPickVideo(f);
            }} />
          )}
          {onPickVideo ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button aria-label={hasCover ? "Change cover" : "Add cover"} className={btn}>
                  <ImagePlus className="h-3.5 w-3.5" />{hasCover ? "Change cover" : "Add cover"}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 border-white/10 bg-[#0b0c10]/85 text-white backdrop-blur-2xl">
                <DropdownMenuItem onSelect={() => photoRef.current?.click()} className="gap-2"><ImagePlus className="h-4 w-4" />Photo</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => (videoAllowed ? videoRef.current?.click() : onLocked?.())} className="gap-2">
                  <Film className="h-4 w-4" />Video ({MAX_COVER_SECONDS}s clip)
                  {!videoAllowed && <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/70"><Lock className="h-3 w-3" />Pro</span>}
                </DropdownMenuItem>
                {videoUrl && onRemoveVideo && (
                  <>
                    <DropdownMenuSeparator className="bg-white/10" />
                    <DropdownMenuItem onSelect={onRemoveVideo} className="gap-2 text-red-300 focus:text-red-300"><Trash2 className="h-4 w-4" />Remove video cover</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <button onClick={() => photoRef.current?.click()} aria-label={url ? "Change cover photo" : "Add cover photo"} className={btn}>
              <ImagePlus className="h-3.5 w-3.5" />{url ? "Change cover" : "Add cover"}
            </button>
          )}
        </>
      )}
    </>
  );
};
export default ProfileCover;
