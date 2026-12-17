import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Loader2, ZoomIn } from "lucide-react";
import { MAX_ZOOM, MIN_ZOOM, centeredView, clampView, cropRect, zoomView, type CropView } from "./cropMath";

type Props = {
  /** The photo the person just picked. Nothing is shown while this is null. */
  file: File | null;
  /** "round" is a square crop shown as a circle (profile picture); "wide" is a banner crop (cover photo). */
  shape: "round" | "wide";
  title: string;
  onCancel: () => void;
  /** Receives a JPEG of just the part inside the frame. */
  onDone: (cropped: File) => void | Promise<void>;
};

const OUTPUT = { round: { w: 800, h: 800 }, wide: { w: 1600, h: 900 } } as const;

/** Lets the person drag and zoom a photo inside a frame to choose which part of it is used. */
export default function ImageCropDialog({ file, shape, title, onCancel, onDone }: Props) {
  const wide = shape === "wide";
  const frameW = Math.min(wide ? 340 : 280, (typeof window === "undefined" ? 400 : window.innerWidth) - 48);
  const frame = useMemo(() => ({ w: frameW, h: wide ? (frameW * 9) / 16 : frameW }), [frameW, wide]);
  const [url, setUrl] = useState<string | null>(null);
  const [img, setImg] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<CropView>({ zoom: 1, x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    if (!file) { setUrl(null); setImg(null); setFailed(false); return; }
    const u = URL.createObjectURL(file);
    setUrl(u); setImg(null); setFailed(false);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const onLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const size = { w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight };
    if (!size.w || !size.h) { setFailed(true); return; }
    setImg(size);
    setView(centeredView(size, frame));
  }, [frame]);

  const move = (e: React.PointerEvent) => {
    if (!img || !pointers.current.has(e.pointerId)) return;
    const prev = pointers.current.get(e.pointerId)!;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current.dist > 0) setView((v) => zoomView(img, frame, v, pinch.current!.zoom * (dist / pinch.current!.dist)));
      return;
    }
    setView((v) => clampView(img, frame, { ...v, x: v.x + (e.clientX - prev.x), y: v.y + (e.clientY - prev.y) }));
  };
  const down = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.zoom };
    }
  };
  const up = (e: React.PointerEvent) => { pointers.current.delete(e.pointerId); if (pointers.current.size < 2) pinch.current = null; };

  const save = async () => {
    if (!file || !img || !imgRef.current) return;
    setSaving(true);
    try {
      const { sx, sy, sw, sh } = cropRect(img, frame, view);
      const out = OUTPUT[shape];
      const canvas = document.createElement("canvas");
      canvas.width = out.w; canvas.height = out.h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, out.w, out.h);
      ctx.drawImage(imgRef.current, sx, sy, sw, sh, 0, 0, out.w, out.h);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
      if (!blob) throw new Error("encode failed");
      await onDone(new File([blob], `${shape === "round" ? "avatar" : "cover"}.jpg`, { type: "image/jpeg" }));
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const s = img ? Math.max(frame.w / img.w, frame.h / img.h) * view.zoom : 1;

  return (
    <Dialog open={!!file} onOpenChange={(open) => { if (!open && !saving) onCancel(); }}>
      <DialogContent className="max-w-sm border-white/10 bg-[#0b0c10] text-white">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="text-white/60">Drag the photo to choose the part you want to show. Pinch or use the slider to zoom.</DialogDescription>
        <div className="flex justify-center">
          <div
            role="img"
            aria-label="Photo preview. Drag to move it."
            data-testid="crop-frame"
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            onWheel={(e) => { if (img) setView((v) => zoomView(img, frame, v, v.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); }}
            className={`relative touch-none select-none overflow-hidden bg-black ${wide ? "rounded-xl" : "rounded-full"} cursor-grab active:cursor-grabbing ring-2 ring-white/30`}
            style={{ width: frame.w, height: frame.h }}
          >
            {url && (
              <img
                ref={imgRef} src={url} alt="" draggable={false} onLoad={onLoad} onError={() => setFailed(true)}
                className="absolute left-0 top-0 max-w-none"
                style={img ? { width: img.w * s, height: img.h * s, transform: `translate(${view.x}px, ${view.y}px)` } : { opacity: 0 }}
              />
            )}
            {!img && !failed && <Loader2 className="absolute inset-0 m-auto size-6 animate-spin text-white/70" />}
            {wide && img && <div aria-hidden className="pointer-events-none absolute inset-0 rounded-xl" style={{ boxShadow: "inset 0 0 0 1px rgba(255,255,255,.25)" }} />}
          </div>
        </div>
        {failed && <p role="alert" className="text-center text-sm text-red-300">This photo couldn't be opened. Try a different one.</p>}
        <label className="flex items-center gap-3 text-xs text-white/70">
          <ZoomIn className="size-4 shrink-0" aria-hidden />
          <input
            type="range" aria-label="Zoom" min={MIN_ZOOM} max={MAX_ZOOM} step={0.01} value={view.zoom} disabled={!img}
            onChange={(e) => img && setView((v) => zoomView(img, frame, v, Number(e.target.value)))}
            className="w-full accent-amber-300"
          />
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} disabled={saving} className="flex-1 rounded-xl bg-white/10 py-2.5 text-sm font-semibold">Cancel</button>
          <button type="button" onClick={() => void save()} disabled={!img || saving} className="flex-1 rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving ? "Saving…" : "Use photo"}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
