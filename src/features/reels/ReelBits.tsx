import { useEffect, useRef, useState } from "react";
import RichText from "@/components/RichText";
import { activeCaption, type Caption } from "@/features/reels/captions";

/** 1234 → "1.2K", 2500000 → "2.5M", like Instagram's counters. */
export const formatCount = (n: number | null | undefined): string => {
  const v = Math.max(0, Number(n) || 0);
  if (v < 1000) return String(v);
  const [d, s] = v < 1_000_000 ? [1000, "K"] : [1_000_000, "M"];
  const x = v / d;
  return `${x >= 100 ? Math.round(x) : Number(x.toFixed(1))}${s}`;
};

/**
 * Thin progress bar along the bottom of the active reel. Drag or tap it to scrub.
 * Follows the video directly so playback doesn't re-render the whole feed.
 */
export const ReelProgress = ({ video }: { video: HTMLVideoElement | null }) => {
  const [p, setP] = useState(0);
  const [dragging, setDragging] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!video) return;
    const update = () => setP(video.duration ? video.currentTime / video.duration : 0);
    update();
    video.addEventListener("timeupdate", update);
    video.addEventListener("seeked", update);
    return () => { video.removeEventListener("timeupdate", update); video.removeEventListener("seeked", update); };
  }, [video]);
  const seek = (clientX: number) => {
    const r = bar.current?.getBoundingClientRect();
    if (!r || !video || !video.duration) return;
    const f = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    video.currentTime = f * video.duration;
    setP(f);
  };
  return (
    <div
      ref={bar}
      role="slider"
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p * 100)}
      tabIndex={-1}
      className="absolute inset-x-0 bottom-0 z-30 flex h-4 touch-none items-end"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); seek(e.clientX); }}
      onPointerMove={(e) => { if (dragging) seek(e.clientX); }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
    >
      <div className={`w-full bg-white/25 transition-[height] ${dragging ? "h-1.5" : "h-[2px]"}`}>
        <div className="h-full bg-white" style={{ width: `${p * 100}%` }} />
      </div>
    </div>
  );
};

/** Caption clamped to two lines with Instagram's "more", hashtags and @mentions tappable. */
export const ReelCaption = ({ text }: { text: string }) => {
  const [open, setOpen] = useState(false);
  const long = text.length > 80 || text.includes("\n");
  return (
    <div onClick={(e) => { e.stopPropagation(); if (long) setOpen((o) => !o); }} className="mt-1 text-xs text-white/90">
      <div className={open ? "max-h-40 overflow-y-auto" : "line-clamp-2"}><RichText text={text} /></div>
      {long && <button type="button" className="font-semibold text-white/70">{open ? "less" : "more"}</button>}
    </div>
  );
};

/** Subtitles for the active reel. Follows the video directly so playback doesn't re-render the whole feed. */
export const ReelSubtitles = ({ video, captions }: { video: HTMLVideoElement | null; captions: Caption[] }) => {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    if (!video) return;
    const update = () => { const c = activeCaption(captions, video.currentTime); setLine(prev => (prev === (c?.text ?? null) ? prev : c?.text ?? null)); };
    update();
    video.addEventListener("timeupdate", update);
    video.addEventListener("seeked", update);
    return () => { video.removeEventListener("timeupdate", update); video.removeEventListener("seeked", update); };
  }, [video, captions]);
  if (!line) return null;
  return (
    <div aria-live="off" data-testid="reel-subtitle" translate="no" className="pointer-events-none absolute inset-x-0 bottom-40 z-10 flex justify-center px-6">
      <span className="max-w-[85%] rounded-lg bg-black/65 px-3 py-1.5 text-center text-sm font-semibold leading-snug text-white">{line}</span>
    </div>
  );
};
