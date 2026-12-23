import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { clampPan, dragPan, frameRatio, overlayFont, paintLook, type Look, type TextOverlay } from "@/utils/editLook";

type Props = {
  kind: "image" | "video";
  url: string;
  look: Look;
  css: string;
  overlays: TextOverlay[];
  /** Crop tab open: drag moves the picture, pinch or scroll zooms, and a grid shows. */
  cropping: boolean;
  selected: string | null;
  onLook: (l: Look) => void;
  onOverlays: (list: TextOverlay[]) => void;
  onSelect: (id: string | null) => void;
  /** Volume of the clip's own sound while previewing. */
  volume: number;
};

/**
 * The editor's preview: draws the photo or video frame through the same code that makes the final file,
 * with draggable text and stickers on top.
 */
const EditStage = forwardRef<HTMLVideoElement | null, Props>(({ kind, url, look, css, overlays, cropping, selected, onLook, onOverlays, onSelect, volume }, ref) => {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const image = useRef<HTMLImageElement | null>(null);
  useImperativeHandle(ref, () => video.current as HTMLVideoElement, [kind, url]);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [src, setSrc] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setArea({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setSrc({ w: 0, h: 0 });
    if (kind !== "image") { image.current = null; return; }
    let dead = false;
    const i = new Image();
    i.onload = () => { if (!dead) { image.current = i; setSrc({ w: i.naturalWidth, h: i.naturalHeight }); } };
    i.src = url;
    return () => { dead = true; };
  }, [kind, url]);

  useEffect(() => { if (video.current) video.current.volume = volume; }, [volume, url]);

  // the on-screen box that holds the finished frame
  const ratio = src.w ? frameRatio(look, src.w, src.h) : 1;
  const box = (() => {
    if (!area.w || !area.h) return { w: 0, h: 0 };
    const w = Math.min(area.w, area.h * ratio);
    return { w, h: w / ratio };
  })();
  // preview pixels: sharp on the screen, but small enough that the photo-only light changes stay quick
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const scale = Math.min(dpr, 1080 / Math.max(1, box.w, box.h));
  const cw = Math.max(2, Math.round(box.w * scale)), ch = Math.max(2, Math.round(box.h * scale));

  const lookRef = useRef(look); lookRef.current = look;
  const cssRef = useRef(css); cssRef.current = css;

  // photos: redraw when anything changes (once per screen refresh at most)
  useEffect(() => {
    if (kind !== "image" || !src.w || !box.w) return;
    const id = requestAnimationFrame(() => {
      const c = canvas.current, img = image.current; const ctx = c?.getContext("2d", { willReadFrequently: true });
      if (!c || !ctx || !img) return;
      paintLook(ctx, img, src.w, src.h, cw, ch, clampPan(look, src.w, src.h, cw, ch), css, { pixels: true });
    });
    return () => cancelAnimationFrame(id);
  }, [kind, src.w, src.h, cw, ch, look, css, box.w]);

  // videos: draw every frame while the editor is open
  useEffect(() => {
    if (kind !== "video" || !src.w || !box.w) return;
    let id = 0;
    const tick = () => {
      const c = canvas.current, v = video.current; const ctx = c?.getContext("2d");
      if (c && ctx && v && v.readyState >= 2) paintLook(ctx, v, src.w, src.h, cw, ch, clampPan(lookRef.current, src.w, src.h, cw, ch), cssRef.current);
      id = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(id);
  }, [kind, src.w, src.h, cw, ch, box.w]);

  // crop gestures: one finger pans, two fingers zoom
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; zoom: number } | null>(null);
  const tapAt = useRef<{ x: number; y: number; t: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    tapAt.current = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (!cropping) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: look.zoom };
    }
  };
  const onMove = (e: React.PointerEvent) => {
    if (!cropping || !src.w) return;
    const prev = pts.current.get(e.pointerId); if (!prev) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size >= 2 && pinch.current) {
      const [a, b] = [...pts.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const zoom = Math.max(1, Math.min(4, pinch.current.zoom * (d / Math.max(1, pinch.current.d))));
      onLook(clampPan({ ...look, zoom }, src.w, src.h, box.w, box.h));
      return;
    }
    onLook(dragPan(look, src.w, src.h, box.w, box.h, e.clientX - prev.x, e.clientY - prev.y));
  };
  const onUp = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId);
    if (pts.current.size < 2) pinch.current = null;
    const t = tapAt.current; tapAt.current = null;
    // a quick tap off the text: deselect it, or play/pause the video
    if (t && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 6 && performance.now() - t.t < 350) {
      if (selected) onSelect(null);
      else if (!cropping && kind === "video" && video.current) { const v = video.current; if (v.paused) void v.play().catch(() => undefined); else v.pause(); }
    }
  };
  const onWheel = (e: React.WheelEvent) => {
    if (!cropping || !src.w) return;
    const zoom = Math.max(1, Math.min(4, look.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
    onLook(clampPan({ ...look, zoom }, src.w, src.h, box.w, box.h));
  };

  // dragging text and stickers
  const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const startDrag = (e: React.PointerEvent, o: TextOverlay) => {
    if (cropping) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: o.id, sx: e.clientX, sy: e.clientY, ox: o.x, oy: o.y, moved: false };
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = drag.current; if (!d || !box.w) return;
    e.stopPropagation();
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    const x = Math.max(0, Math.min(1, d.ox + dx / box.w)), y = Math.max(0, Math.min(1, d.oy + dy / box.h));
    onOverlays(overlays.map((o) => (o.id === d.id ? { ...o, x, y } : o)));
  };
  const endDrag = (e: React.PointerEvent) => {
    const d = drag.current; drag.current = null;
    e.stopPropagation();
    if (d && !d.moved) onSelect(d.id);
  };

  return (
    <div ref={wrap} className="relative flex h-full w-full items-center justify-center overflow-hidden">
      {kind === "video" && (
        // the real video stays (almost invisibly) on the page so phones keep decoding it; the canvas shows the edit
        <video ref={video} key={url} src={url} autoPlay loop playsInline className="pointer-events-none absolute left-0 top-0 h-[2px] w-[2px] opacity-[0.01]"
          onLoadedMetadata={(e) => setSrc({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })} />
      )}
      {box.w > 0 && (
        <div className="relative touch-none select-none" style={{ width: box.w, height: box.h }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}>
          <canvas ref={canvas} width={cw} height={ch} className="block h-full w-full" />
          {cropping && (
            <div className="pointer-events-none absolute inset-0 ring-1 ring-white/70">
              <div className="absolute inset-y-0 left-1/3 w-px bg-white/40" /><div className="absolute inset-y-0 left-2/3 w-px bg-white/40" />
              <div className="absolute inset-x-0 top-1/3 h-px bg-white/40" /><div className="absolute inset-x-0 top-2/3 h-px bg-white/40" />
            </div>
          )}
          {overlays.map((o) => {
            const px = Math.max(8, o.size * box.w);
            const outline = o.style === "outline" && !o.emoji;
            return (
              <div key={o.id} role="button" tabIndex={0} aria-label={o.emoji ? `Sticker ${o.text}` : `Text: ${o.text}`}
                onPointerDown={(e) => startDrag(e, o)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
                onKeyDown={(e) => { if (e.key === "Enter") onSelect(o.id); }}
                className={`absolute whitespace-pre text-center ${cropping ? "pointer-events-none opacity-60" : "cursor-move"} ${selected === o.id ? "outline-dashed outline-2 outline-offset-4 outline-white/90" : ""}`}
                style={{
                  left: o.x * box.w, top: o.y * box.h, transform: "translate(-50%, -50%)",
                  font: overlayFont(o, px), lineHeight: 1.2, color: o.color,
                  ...(o.style === "box" && !o.emoji ? { background: o.color.toLowerCase() === "#ffffff" ? "rgba(0,0,0,0.72)" : "rgba(255,255,255,0.92)", padding: `${px * 0.2}px ${px * 0.35}px`, borderRadius: px * 0.3 } : {}),
                  ...(outline ? { WebkitTextStroke: `${px * 0.14}px ${o.color.toLowerCase() === "#000000" ? "#ffffff" : "#000000"}`, paintOrder: "stroke fill" } : {}),
                  ...(o.style === "plain" && !o.emoji ? { textShadow: `0 ${px * 0.04}px ${px * 0.18}px rgba(0,0,0,0.55)` } : {}),
                }}>
                {o.text}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
EditStage.displayName = "EditStage";
export default EditStage;
