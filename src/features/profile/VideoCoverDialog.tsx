import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Move, Scissors, VolumeX, ZoomIn } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  MAX_COVER_SECONDS, clampCoverRange, fmtSeconds, frameAt, initialCoverRange, loadVideo, posterOf, trimCoverClip,
  CoverTrimError, cropIsWholeFrame, evenCrop, type CoverRange,
} from "./videoCover";
import { MAX_ZOOM, MIN_ZOOM, centeredView, clampView, cropRect, zoomView, type CropView } from "./cropMath";

type Props = {
  /** The video the person just picked. Nothing is shown while this is null. */
  file: File | null;
  onCancel: () => void;
  /** Receives the trimmed, silent clip and a still from it. `report` updates the status line while it uploads. */
  onDone: (clip: File, poster: File | null, report: (msg: string) => void) => Promise<void>;
};

const THUMBS = 8;
type Drag = { mode: "start" | "end" | "both"; x: number; range: CoverRange } | null;

/** Lets a Premium Pro member choose up to 10 seconds of a video for their profile cover. */
export default function VideoCoverDialog({ file, onCancel, onDone }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [range, setRange] = useState<CoverRange>({ start: 0, end: 0 });
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(null);
  const rangeRef = useRef(range);
  rangeRef.current = range;

  // Framing: the clip is cropped to the same 16:9 banner as a cover photo. Drag to move, pinch or slide to zoom.
  const frameW = Math.min(336, (typeof window === "undefined" ? 400 : window.innerWidth) - 48);
  const frame = useMemo(() => ({ w: frameW, h: (frameW * 9) / 16 }), [frameW]);
  const [vid, setVid] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<CropView>({ zoom: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    if (!file) { setUrl(null); setDuration(0); setThumbs([]); setFailed(null); setBusy(null); setVid(null); return; }
    const u = URL.createObjectURL(file);
    setUrl(u); setDuration(0); setThumbs([]); setFailed(null); setVid(null);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  // A row of stills along the bottom so people can see where the good part is.
  useEffect(() => {
    if (!url || !duration) return;
    let cancelled = false;
    const made: string[] = [];
    void (async () => {
      try {
        const v = await loadVideo(url);
        for (let i = 0; i < THUMBS && !cancelled; i++) {
          const jpg = await frameAt(v, ((i + 0.5) / THUMBS) * duration, 160, 0.6);
          if (!jpg || cancelled) break;
          made.push(URL.createObjectURL(jpg));
          setThumbs([...made]);
        }
        v.removeAttribute("src"); v.load();
      } catch { /* the strip is only a guide; trimming still works without it */ }
    })();
    return () => { cancelled = true; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [url, duration]);

  const onMeta = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const d = e.currentTarget.duration;
    if (!Number.isFinite(d) || d <= 0) { setFailed("This video couldn't be opened. Try a different one."); return; }
    const size = { w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight };
    if (size.w && size.h) { setVid(size); setView(centeredView(size, frame)); }
    setDuration(d);
    setRange(initialCoverRange(d));
  };

  const panMove = (e: React.PointerEvent) => {
    if (!vid || busy || !pointers.current.has(e.pointerId)) return;
    const prev = pointers.current.get(e.pointerId)!;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current.dist > 0) setView((v) => zoomView(vid, frame, v, pinch.current!.zoom * (dist / pinch.current!.dist)));
      return;
    }
    setView((v) => clampView(vid, frame, { ...v, x: v.x + (e.clientX - prev.x), y: v.y + (e.clientY - prev.y) }));
  };
  const panDown = (e: React.PointerEvent) => {
    if (busy) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.zoom };
    }
  };
  const panUp = (e: React.PointerEvent) => { pointers.current.delete(e.pointerId); if (pointers.current.size < 2) pinch.current = null; };

  // Loop just the chosen part in the preview.
  const onTime = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget, r = rangeRef.current;
    if (v.currentTime >= r.end || v.currentTime < r.start - 0.25) { v.currentTime = r.start; void v.play().catch(() => undefined); }
  };
  useEffect(() => {
    const v = videoRef.current;
    if (v && duration && !drag.current) { v.currentTime = range.start; void v.play().catch(() => undefined); }
  }, [range.start, range.end, duration]);

  const secondsPerPx = () => duration / Math.max(1, stripRef.current?.clientWidth ?? 1);
  const down = (mode: "start" | "end" | "both") => (e: React.PointerEvent) => {
    if (busy || !duration) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { mode, x: e.clientX, range: rangeRef.current };
    videoRef.current?.pause();
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dt = (e.clientX - d.x) * secondsPerPx();
    const next = d.mode === "start" ? { start: d.range.start + dt, end: d.range.end }
      : d.mode === "end" ? { start: d.range.start, end: d.range.end + dt }
      : { start: d.range.start + dt, end: d.range.end + dt };
    const r = clampCoverRange(next, duration, d.mode);
    setRange(r);
    const v = videoRef.current;
    if (v) v.currentTime = d.mode === "end" ? Math.max(r.start, r.end - 0.1) : r.start;
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    const v = videoRef.current;
    if (v) { v.currentTime = rangeRef.current.start; void v.play().catch(() => undefined); }
  };
  const nudge = (mode: "start" | "end") => (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -0.5 : e.key === "ArrowRight" || e.key === "ArrowUp" ? 0.5 : 0;
    if (!step || !duration) return;
    e.preventDefault();
    setRange((r) => clampCoverRange(mode === "start" ? { ...r, start: r.start + step } : { ...r, end: r.end + step }, duration, mode));
  };

  const save = async () => {
    if (!file || !duration) return;
    setBusy("Cutting your clip… 0%"); setFailed(null);
    videoRef.current?.pause();
    try {
      const rect = vid ? evenCrop(cropRect(vid, frame, view), vid) : undefined;
      const crop = rect && vid ? { rect, whole: cropIsWholeFrame(rect, vid) } : undefined;
      const clip = await trimCoverClip(file, range, (p) => setBusy(`Cutting your clip… ${p}%`), crop);
      setBusy("Getting a still for slow connections…");
      const poster = await posterOf(clip);
      setBusy("Uploading…");
      await onDone(clip, poster, (msg) => setBusy(msg));
    } catch (err) {
      setFailed(err instanceof CoverTrimError ? err.message : "Couldn't make your cover. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const scale = vid ? Math.max(frame.w / vid.w, frame.h / vid.h) * view.zoom : 1;
  const pct = (t: number) => (duration ? (t / duration) * 100 : 0);
  const len = range.end - range.start;

  return (
    <Dialog open={!!file} onOpenChange={(open) => { if (!open && !busy) onCancel(); }}>
      <DialogContent className="max-w-sm border-white/10 bg-[#0b0c10]/90 text-white backdrop-blur-2xl">
        <DialogTitle>Choose your video cover</DialogTitle>
        <DialogDescription className="text-white/60">
          Drag the picture to frame it, then drag the bar below to pick up to {MAX_COVER_SECONDS} seconds. It loops without sound behind your profile, and everyone who visits sees it.
        </DialogDescription>

        <div
          role="img" aria-label="Cover preview. Drag to move the video inside the frame."
          data-testid="video-crop-frame"
          onPointerDown={panDown} onPointerMove={panMove} onPointerUp={panUp} onPointerCancel={panUp}
          onWheel={(e) => { if (vid && !busy) setView((v) => zoomView(vid, frame, v, v.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); }}
          className="relative mx-auto touch-none select-none overflow-hidden rounded-xl bg-black ring-2 ring-white/20 cursor-grab active:cursor-grabbing"
          style={{ width: frame.w, height: frame.h }}
        >
          {url && (
            <video
              ref={videoRef} src={url} muted playsInline autoPlay preload="auto" disablePictureInPicture
              onLoadedMetadata={onMeta} onTimeUpdate={onTime} onError={() => setFailed("This video couldn't be opened. Try a different one.")}
              className="pointer-events-none absolute left-0 top-0 max-w-none"
              style={vid ? { width: vid.w * scale, height: vid.h * scale, transform: `translate(${view.x}px, ${view.y}px)` } : { width: "100%", height: "100%", objectFit: "cover" }}
            />
          )}
          {vid && <span className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md"><Move className="size-3" />Drag to frame</span>}
          {!duration && !failed && <Loader2 className="absolute inset-0 m-auto size-6 animate-spin text-white/70" />}
          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md"><VolumeX className="size-3" />Plays muted</span>
          {duration > 0 && <span className="absolute bottom-2 right-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold tabular-nums backdrop-blur-md">{len.toFixed(1)}s</span>}
        </div>

        <label className="flex items-center gap-3 text-xs text-white/70">
          <ZoomIn className="size-4 shrink-0" aria-hidden />
          <input
            type="range" aria-label="Zoom" min={MIN_ZOOM} max={MAX_ZOOM} step={0.01} value={view.zoom} disabled={!vid || !!busy}
            onChange={(e) => vid && setView((v) => zoomView(vid, frame, v, Number(e.target.value)))}
            className="w-full accent-amber-300"
          />
        </label>

        {/* Timeline: stills along the video, with the chosen part framed. */}
        <div
          ref={stripRef}
          className="relative h-14 w-full touch-none select-none overflow-hidden rounded-xl liquid-glass"
          onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          aria-label="Video timeline"
        >
          <div aria-hidden className="absolute inset-0 flex">
            {Array.from({ length: THUMBS }, (_, i) => (
              <div key={i} className="h-full flex-1 bg-white/5">{thumbs[i] && <img src={thumbs[i]} alt="" className="h-full w-full object-cover" draggable={false} />}</div>
            ))}
          </div>
          {duration > 0 && (
            <>
              <div aria-hidden className="absolute inset-y-0 left-0 bg-black/60" style={{ width: `${pct(range.start)}%` }} />
              <div aria-hidden className="absolute inset-y-0 right-0 bg-black/60" style={{ width: `${100 - pct(range.end)}%` }} />
              <div
                data-testid="cover-window"
                onPointerDown={down("both")}
                className="absolute inset-y-0 cursor-grab rounded-lg border-2 border-amber-300 shadow-[0_0_16px_rgba(252,211,77,.35)] active:cursor-grabbing"
                style={{ left: `${pct(range.start)}%`, width: `${pct(range.end) - pct(range.start)}%` }}
              >
                <div
                  role="slider" tabIndex={0} aria-label="Clip start" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={range.start} aria-valuetext={fmtSeconds(range.start)}
                  onPointerDown={down("start")} onKeyDown={nudge("start")}
                  className="absolute inset-y-0 -left-1 flex w-4 cursor-ew-resize items-center justify-center rounded-l-md bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                ><span className="h-5 w-0.5 rounded bg-black/60" /></div>
                <div
                  role="slider" tabIndex={0} aria-label="Clip end" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={range.end} aria-valuetext={fmtSeconds(range.end)}
                  onPointerDown={down("end")} onKeyDown={nudge("end")}
                  className="absolute inset-y-0 -right-1 flex w-4 cursor-ew-resize items-center justify-center rounded-r-md bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                ><span className="h-5 w-0.5 rounded bg-black/60" /></div>
              </div>
            </>
          )}
        </div>
        {duration > 0 && (
          <p className="flex items-center justify-between text-[11px] tabular-nums text-white/60">
            <span>{fmtSeconds(range.start)}</span><span className="inline-flex items-center gap-1"><Scissors className="size-3" />{len.toFixed(1)} of {Math.min(MAX_COVER_SECONDS, duration).toFixed(0)}s max</span><span>{fmtSeconds(range.end)}</span>
          </p>
        )}

        {failed && <p role="alert" className="text-center text-sm text-red-300">{failed}</p>}
        {busy && <p role="status" className="flex items-center justify-center gap-2 text-center text-xs text-white/70"><Loader2 className="size-3.5 animate-spin" />{busy}</p>}

        <div className="flex gap-2">
          <button type="button" onClick={onCancel} disabled={!!busy} className="flex-1 rounded-xl bg-white/10 py-2.5 text-sm font-semibold disabled:opacity-50">Cancel</button>
          <button type="button" onClick={() => void save()} disabled={!duration || !!busy} className="flex-1 rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? "Saving…" : "Use clip"}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
