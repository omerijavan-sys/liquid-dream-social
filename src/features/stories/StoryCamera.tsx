import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, RotateCcw, Circle, Check, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { CAMERA_CONSTRAINTS, pickVideoMime, videoExt } from "@/utils/media";
import { coverCrop } from "@/features/reels/remix";
import { BOOMERANG_CAPTURE_MS, BOOMERANG_FRAMES, BOOMERANG_PLAY_MS, LAYOUT_TEMPLATES, STORY_H, STORY_W, boomerangPlayback, cellCount, layoutCells, type LayoutTemplate } from "./storyCamera";

const BG = "#000";
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** Draw the live camera into a box, cropped to fill it; the front camera is mirrored like a selfie. */
const drawCover = (ctx: CanvasRenderingContext2D, v: HTMLVideoElement, x: number, y: number, w: number, h: number, mirror: boolean) => {
  const c = coverCrop(v.videoWidth, v.videoHeight, w, h);
  ctx.save();
  if (mirror) { ctx.translate(x * 2 + w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(v, c.x, c.y, c.w, c.h, x, y, w, h);
  ctx.restore();
};

/** Story camera for Boomerang (a short burst that plays forward and back) and Layout (several photos in one picture). */
const StoryCamera = ({ mode, onClose, onDone }: { mode: "boomerang" | "layout"; onClose: () => void; onDone: (file: File) => void }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [template, setTemplate] = useState<LayoutTemplate>("two-down");
  const [shots, setShots] = useState<{ canvas: HTMLCanvasElement; url: string }[]>([]);

  useEffect(() => {
    let dead = false;
    setReady(false);
    void (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, ...CAMERA_CONSTRAINTS }, audio: false });
        if (dead) { s.getTracks().forEach(t => t.stop()); return; }
        streamRef.current?.getTracks().forEach(t => t.stop());
        streamRef.current = s;
        if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play().catch(() => undefined); }
        setReady(true);
      } catch { if (!dead) setError("Allow camera access to use this."); }
    })();
    return () => { dead = true; };
  }, [facing]);
  useEffect(() => () => { streamRef.current?.getTracks().forEach(t => t.stop()); }, []);

  const mirror = facing === "user";
  const snap = (w: number, h: number): HTMLCanvasElement | null => {
    const v = videoRef.current;
    if (!v?.videoWidth) return null;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    drawCover(ctx, v, 0, 0, w, h, mirror);
    return c;
  };

  // ---- Boomerang: grab a burst of frames, then record them playing forward and back, three times ----
  const makeBoomerang = async () => {
    const w = 540, h = 960;
    setBusy("Hold still… capturing");
    const frames: HTMLCanvasElement[] = [];
    for (let i = 0; i < BOOMERANG_FRAMES; i++) {
      const f = snap(w, h);
      if (f) frames.push(f);
      await sleep(BOOMERANG_CAPTURE_MS);
    }
    if (frames.length < 3) { setBusy(null); toast.error("Couldn't capture. Try again."); return; }
    setBusy("Making your Boomerang…");
    const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx || typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") { setBusy(null); toast.error("Boomerang isn't supported in this browser."); return; }
    const mime = pickVideoMime();
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(canvas.captureStream(30), { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 4_000_000 });
    rec.ondataavailable = e => e.data.size > 0 && chunks.push(e.data);
    const stopped = new Promise<void>(res => { rec.onstop = () => res(); });
    ctx.drawImage(frames[0], 0, 0);
    rec.start();
    for (const idx of boomerangPlayback(frames.length)) { ctx.drawImage(frames[idx], 0, 0); await sleep(BOOMERANG_PLAY_MS); }
    rec.stop(); await stopped;
    setBusy(null);
    const type = (rec.mimeType || mime || "video/webm").split(";")[0];
    const blob = new Blob(chunks, { type });
    if (blob.size < 1000) { toast.error("Couldn't make the Boomerang. Try again."); return; }
    onDone(new File([blob], `boomerang-${Date.now()}.${videoExt(type)}`, { type }));
  };

  // ---- Layout: one photo per cell, then a single picture ----
  const need = cellCount(template);
  const takeShot = () => {
    const cell = layoutCells(template)[shots.length];
    if (!cell) return;
    const c = snap(Math.round(cell.w / 2), Math.round(cell.h / 2)); // half size is plenty for a preview and keeps memory small
    if (!c) return;
    setShots(s => [...s, { canvas: c, url: c.toDataURL("image/jpeg", 0.8) }]);
  };
  const finishLayout = async () => {
    const out = document.createElement("canvas"); out.width = STORY_W; out.height = STORY_H;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = BG; ctx.fillRect(0, 0, STORY_W, STORY_H);
    layoutCells(template).forEach((r, i) => { const s = shots[i]; if (s) { const c = coverCrop(s.canvas.width, s.canvas.height, r.w, r.h); ctx.drawImage(s.canvas, c.x, c.y, c.w, c.h, r.x, r.y, r.w, r.h); } });
    const blob = await new Promise<Blob | null>(res => out.toBlob(res, "image/jpeg", 0.92));
    if (!blob) { toast.error("Couldn't make the picture. Try again."); return; }
    onDone(new File([blob], `layout-${Date.now()}.jpg`, { type: "image/jpeg" }));
  };
  const changeTemplate = (t: LayoutTemplate) => { setTemplate(t); setShots([]); };

  const cells = layoutCells(template, 100, 177.78, 1.5);
  return createPortal(
    <div role="dialog" aria-label={mode === "boomerang" ? "Boomerang" : "Layout"} className="fixed inset-0 z-[120] flex flex-col bg-black text-white">
      <div className="flex items-center gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" aria-label="Close camera" onClick={onClose}><X className="h-6 w-6" /></button>
        <p className="flex-1 text-sm font-semibold">{mode === "boomerang" ? "Boomerang" : "Layout"}</p>
        <button type="button" aria-label="Flip camera" disabled={!!busy} onClick={() => setFacing(f => (f === "user" ? "environment" : "user"))}><RotateCcw className="h-5 w-5" /></button>
      </div>
      <div className="relative mx-auto flex min-h-0 w-full max-w-md flex-1 items-center justify-center p-3">
        <div className="relative aspect-[9/16] max-h-full overflow-hidden rounded-2xl bg-neutral-900">
          <video ref={videoRef} muted playsInline className={`h-full w-full object-cover ${mirror ? "-scale-x-100" : ""} ${mode === "layout" ? "opacity-40" : ""}`} />
          {mode === "layout" && (
            <div className="absolute inset-0" aria-label="Layout preview">
              {cells.map((c, i) => (
                <div key={i} className="absolute overflow-hidden border border-white/70" style={{ left: `${c.x}%`, top: `${(c.y / 177.78) * 100}%`, width: `${c.w}%`, height: `${(c.h / 177.78) * 100}%` }}>
                  {shots[i] ? <img src={shots[i].url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" /> : <span className="absolute inset-0 flex items-center justify-center text-xs text-white/80">{i === shots.length ? "Next" : i + 1}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
        {error && <p role="alert" className="absolute inset-x-6 rounded-xl bg-black/85 p-4 text-center text-sm">{error}</p>}
        {busy && <p className="absolute rounded-xl bg-black/80 px-4 py-2 text-sm">{busy}</p>}
      </div>
      <div className="mx-auto w-full max-w-md space-y-3 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {mode === "layout" && (
          <div className="flex gap-2 overflow-x-auto">
            {LAYOUT_TEMPLATES.map(t => (
              <button key={t.id} type="button" aria-pressed={template === t.id} disabled={!!busy} onClick={() => changeTemplate(t.id)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${template === t.id ? "bg-white text-black" : "bg-white/15"}`}>{t.label}</button>
            ))}
          </div>
        )}
        <p className="text-center text-[11px] text-white/60">{mode === "boomerang" ? "Tap once, then move. It plays forward and back on a loop." : shots.length < need ? `Take photo ${shots.length + 1} of ${need}.` : "All set. Tap the tick to continue."}</p>
        <div className="flex items-center justify-center gap-6">
          {mode === "layout" && <button type="button" aria-label="Remove last photo" disabled={!shots.length || !!busy} onClick={() => setShots(s => s.slice(0, -1))} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 disabled:opacity-40"><Undo2 className="h-5 w-5" /></button>}
          {mode === "boomerang"
            ? <button type="button" aria-label="Capture Boomerang" disabled={!ready || !!busy || !!error} onClick={() => void makeBoomerang()} className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-red-600 disabled:opacity-40"><Circle className="h-6 w-6 fill-white" /></button>
            : <button type="button" aria-label="Take photo" disabled={!ready || shots.length >= need || !!error} onClick={takeShot} className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-white/20 disabled:opacity-40"><Circle className="h-6 w-6 fill-white" /></button>}
          {mode === "layout" && <button type="button" aria-label="Use layout" disabled={shots.length < need} onClick={() => void finishLayout()} className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black disabled:opacity-40"><Check className="h-5 w-5" /></button>}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default StoryCamera;
