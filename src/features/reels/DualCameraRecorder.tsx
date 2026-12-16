import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Circle, Square, PictureInPicture2, Rows2 } from "lucide-react";
import { toast } from "sonner";
import { CAMERA_CONSTRAINTS, VIDEO_BITRATE, pickVideoMime, videoExt } from "@/utils/media";
import { coverCrop } from "./remix";
import { DUAL_H, DUAL_W, MAX_DUAL_SECONDS, cameraErrorMessage, dualPlacements, hits, pipRect, type DualLayout } from "./dualCamera";

/** Records the front and back cameras at the same time onto one canvas (with the microphone), like Instagram's Dual. */
const DualCameraRecorder = ({ onClose, onDone }: { onClose: () => void; onDone: (file: File) => void }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frontRef = useRef<HTMLVideoElement>(null);
  const backRef = useRef<HTMLVideoElement>(null);
  const streams = useRef<MediaStream[]>([]);
  const recRef = useRef<MediaRecorder | null>(null);
  const frameRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const layoutRef = useRef<DualLayout>("pip");
  const swapRef = useRef(false);
  const [layout, setLayoutState] = useState<DualLayout>("pip");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);

  const setLayout = (l: DualLayout) => { layoutRef.current = l; setLayoutState(l); };

  useEffect(() => {
    let dead = false;
    void (async () => {
      let n = 0;
      try {
        // The back camera comes with the microphone; the front camera is video only.
        const back = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: "environment" }, ...CAMERA_CONSTRAINTS }, audio: true });
        if (dead) { back.getTracks().forEach(t => t.stop()); return; }
        streams.current.push(back); n = 1;
        const front = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", ...CAMERA_CONSTRAINTS }, audio: false });
        if (dead) { front.getTracks().forEach(t => t.stop()); return; }
        streams.current.push(front);
        if (backRef.current) { backRef.current.srcObject = back; await backRef.current.play().catch(() => undefined); }
        if (frontRef.current) { frontRef.current.srcObject = front; await frontRef.current.play().catch(() => undefined); }
        // Some phones accept the second request but silently stop the first camera.
        if (back.getVideoTracks().every(t => t.readyState === "ended")) throw Object.assign(new Error("first camera stopped"), { name: "NotReadableError" });
        setReady(true);
      } catch (e) {
        if (!dead) setError(cameraErrorMessage(e, n === 1));
      }
    })();
    return () => {
      dead = true;
      cancelAnimationFrame(frameRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
      streams.current.forEach(s => s.getTracks().forEach(t => t.stop()));
      streams.current = [];
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !ready) return;
    const paint = () => {
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, DUAL_W, DUAL_H);
      for (const p of dualPlacements(layoutRef.current, swapRef.current)) {
        const v = p.cam === "front" ? frontRef.current : backRef.current;
        if (!v?.videoWidth) continue;
        const c = coverCrop(v.videoWidth, v.videoHeight, p.dest.w, p.dest.h);
        ctx.save();
        if (p.cam === "front") { ctx.translate(p.dest.x * 2 + p.dest.w, 0); ctx.scale(-1, 1); } // selfie view, like the mirror
        ctx.drawImage(v, c.x, c.y, c.w, c.h, p.dest.x, p.dest.y, p.dest.w, p.dest.h);
        ctx.restore();
      }
      frameRef.current = requestAnimationFrame(paint);
    };
    paint();
    return () => cancelAnimationFrame(frameRef.current);
  }, [ready]);

  // Closing mid-recording throws the clip away instead of handing it to the page behind.
  const cancelledRef = useRef(false);
  useEffect(() => { cancelledRef.current = false; return () => { cancelledRef.current = true; }; }, []);
  const cancel = () => { cancelledRef.current = true; stop(); onClose(); };

  const stop = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    const r = recRef.current;
    if (r && r.state !== "inactive") r.stop();
    setRecording(false);
  };

  const start = () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") { toast.error("Recording isn't supported in this browser."); return; }
    const out = canvas.captureStream(30);
    streams.current[0]?.getAudioTracks().forEach(t => out.addTrack(t));
    const mime = pickVideoMime();
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(out, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: VIDEO_BITRATE, audioBitsPerSecond: 128000 });
    rec.ondataavailable = e => e.data.size > 0 && chunks.push(e.data);
    rec.onstop = () => {
      if (cancelledRef.current) return;
      const type = rec.mimeType || mime || "video/webm";
      onDone(new File([new Blob(chunks, { type })], `dual-${Date.now()}.${videoExt(type)}`, { type }));
    };
    rec.start();
    recRef.current = rec; setRecording(true); setSecs(0);
    timerRef.current = setInterval(() => setSecs(s => { if (s + 1 >= MAX_DUAL_SECONDS) stop(); return s + 1; }), 1000);
  };

  // Tap the small window (pip) or either half (split) to swap the two cameras.
  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * DUAL_W, y = ((e.clientY - r.top) / r.height) * DUAL_H;
    if (layoutRef.current === "split" || hits(pipRect("pip"), x, y)) swapRef.current = !swapRef.current;
  };

  const layoutBtn = (l: DualLayout, label: string, Icon: typeof Rows2) => (
    <button key={l} type="button" aria-pressed={layout === l} onClick={() => setLayout(l)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold ${layout === l ? "bg-white text-black" : "bg-white/15 text-white"}`}><Icon className="h-4 w-4" />{label}</button>
  );

  return createPortal(
    <div role="dialog" aria-label="Dual camera" className="fixed inset-0 z-[120] flex flex-col bg-black text-white">
      <div className="flex items-center gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" aria-label="Close dual camera" onClick={cancel}><X className="h-6 w-6" /></button>
        <p className="flex-1 text-sm font-semibold">Dual camera</p>
      </div>
      <div className="relative mx-auto flex min-h-0 w-full max-w-md flex-1 items-center justify-center p-3">
        <canvas ref={canvasRef} width={DUAL_W} height={DUAL_H} onClick={onCanvasClick} className="max-h-full max-w-full rounded-2xl bg-neutral-900 object-contain" style={{ aspectRatio: `${DUAL_W}/${DUAL_H}` }} />
        <video ref={frontRef} muted playsInline className="pointer-events-none absolute h-px w-px opacity-0" />
        <video ref={backRef} muted playsInline className="pointer-events-none absolute h-px w-px opacity-0" />
        {error && <p role="alert" className="absolute inset-x-6 rounded-xl bg-black/85 p-4 text-center text-sm">{error}</p>}
        {!error && !ready && <p className="absolute text-sm text-white/80">Opening both cameras…</p>}
        {recording && <span className="absolute left-6 top-6 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold">● {secs}s</span>}
      </div>
      <div className="mx-auto w-full max-w-md space-y-3 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex gap-2">{layoutBtn("pip", "Picture in picture", PictureInPicture2)}{layoutBtn("split", "Top and bottom", Rows2)}</div>
        <p className="text-center text-[11px] text-white/60">Tap the small window (or either half) to swap the cameras.</p>
        <div className="flex justify-center">
          {recording
            ? <button type="button" aria-label="Stop recording" onClick={stop} className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-red-600"><Square className="h-6 w-6 fill-white" /></button>
            : <button type="button" aria-label="Start recording" disabled={!ready || !!error} onClick={start} className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-red-600 disabled:opacity-40"><Circle className="h-6 w-6 fill-white" /></button>}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default DualCameraRecorder;
