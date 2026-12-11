import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BLANK_POSTER } from "@/lib/blankPoster";
import { isVideoMedia } from "@/utils/media";
import type { StoryItem } from "./storyData";

const PHOTO_MS = 5000;

/**
 * Full-screen player for a list of stories (used for highlights).
 * Tap the left third to go back, the rest to go forward; press and hold to pause.
 */
const StoryPlayer = ({ stories, title, onClose, actions }: {
  stories: StoryItem[];
  title: string;
  onClose: () => void;
  actions?: ReactNode;
}) => {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const holdTimer = useRef<number>();
  const held = useRef(false);
  const story = stories[index];
  const video = story ? isVideoMedia(story.media_url) : false;

  const paint = (p: number) => { progress.current = p; if (barRef.current) barRef.current.style.width = `${p * 100}%`; };
  const go = useCallback((delta: number) => {
    const next = index + delta;
    paint(0);
    if (videoRef.current && next < 0) videoRef.current.currentTime = 0;
    if (next >= stories.length) onClose();
    else setIndex(Math.max(0, next));
  }, [index, stories.length, onClose]);

  // Photos advance on a timer that keeps its place while paused.
  useEffect(() => {
    if (!story || video || paused) return;
    const start = Date.now() - progress.current * PHOTO_MS;
    let frame = 0;
    const tick = () => {
      const p = Math.min((Date.now() - start) / PHOTO_MS, 1);
      paint(p);
      if (p < 1) frame = requestAnimationFrame(tick); else go(1);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [story, video, paused, go]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (paused) v.pause(); else void v.play().catch(() => {});
  }, [paused, index]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", onKey); };
  }, [onClose, go]);

  if (!story) return null;
  const down = () => { held.current = false; holdTimer.current = window.setTimeout(() => { held.current = true; setPaused(true); }, 220); };
  const up = (e: React.PointerEvent<HTMLElement>) => {
    window.clearTimeout(holdTimer.current);
    if (held.current) { held.current = false; setPaused(false); return; }
    const r = e.currentTarget.getBoundingClientRect();
    go(e.clientX - r.left < r.width * 0.35 ? -1 : 1);
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${title} highlight`} className="fixed inset-0 z-[100] flex flex-col bg-black">
      <div className="absolute inset-0 flex items-center justify-center">
        {video ? (
          <video ref={videoRef} key={story.id} src={story.media_url} poster={story.thumbnail_url || BLANK_POSTER} autoPlay playsInline className="h-full w-full object-contain"
            onEnded={() => go(1)}
            onTimeUpdate={(e) => { const v = e.currentTarget; if (Number.isFinite(v.duration)) paint(v.currentTime / v.duration); }} />
        ) : (
          <img key={story.id} src={story.media_url} alt="" className="h-full w-full object-contain" />
        )}
        <div role="presentation" onPointerDown={down} onPointerUp={up}
          onPointerLeave={() => { window.clearTimeout(holdTimer.current); if (held.current) { held.current = false; setPaused(false); } }}
          className="absolute inset-0 touch-manipulation select-none" />
      </div>
      <div className="safe-area-top absolute left-3 right-3 top-3 z-10 rounded-lg bg-black/40 p-3 backdrop-blur-md">
        <div className="flex gap-1">
          {stories.map((s, i) => (
            <div key={s.id} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30">
              {i === index
                ? <div ref={barRef} className="h-full rounded-full bg-white" style={{ width: "0%" }} />
                : <div className="h-full rounded-full bg-white" style={{ width: i < index ? "100%" : "0%" }} />}
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{title}</p>
            <p className="text-xs text-white/70">{new Date(story.created_at).toLocaleDateString()}</p>
          </div>
          <div className="flex items-center gap-2">
            {actions}
            <Button variant="secondary" size="icon" aria-label="Close highlight" onClick={onClose} className="h-8 w-8 rounded-full"><X /></Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default StoryPlayer;
