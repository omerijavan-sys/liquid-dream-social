import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Circle, Square, Columns2, ArrowRightFromLine, Mic, MicOff } from "lucide-react";
import { toast } from "sonner";
import { CAMERA_CONSTRAINTS, VIDEO_BITRATE, pickVideoMime, videoExt } from "@/utils/media";
import { MAX_REMIX_SECONDS, REMIX_H, REMIX_W, coverCrop, remixPlacements, type RemixMode } from "./remix";

export type RemixSource = { id: string; video_url: string; username: string };

/**
 * Records a new reel next to (or right after) someone else's reel.
 * The camera and the original are drawn onto a dedicated canvas that is recorded together with the audio,
 * so what you see here is exactly what gets posted.
 */
const RemixRecorder = ({ source, onClose, onDone }: { source: RemixSource; onClose: () => void; onDone: (file: File, mode: RemixMode) => void }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const camRef = useRef<HTMLVideoElement>(null);
  const srcRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const frameRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const modeRef = useRef<RemixMode>("side_by_side");
  const endedRef = useRef(false);
  const objectUrlRef = useRef<string | null>(null);

  const [mode, setModeState] = useState<RemixMode>("side_by_side");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const [micOn, setMicOn] = useState(true);

  const setMode = (m: RemixMode) => { modeRef.current = m; setModeState(m); };

  // Camera + a same-origin copy of the original (a cross-origin video would taint the canvas and block recording).
  useEffect(() => {
    let dead = false;
    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", ...CAMERA_CONSTRAINTS }, audio: true });
        if (dead) { stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = stream;
        if (camRef.current) { camRef.current.srcObject = stream; await camRef.current.play().catch(() => undefined); }
      } catch {
        if (!dead) setError("Allow camera and microphone access to record a Remix.");
        return;
      }
      try {
        const res = await fetch(source.video_url);
        if (!res.ok) throw new Error(String(res.status));
        const url = URL.createObjectURL(await res.blob());
        if (dead) { URL.revokeObjectURL(url); return; }
        objectUrlRef.current = url;
        if (srcRef.current) { srcRef.current.src = url; srcRef.current.load(); }
        setReady(true);
      } catch {
        if (!dead) setError("Couldn't load the original reel. Check your connection and try again.");
      }
    })();
    return () => {
      dead = true;
      cancelAnimationFrame(frameRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach(t => t.stop());
      void audioRef.current?.close().catch(() => undefined);
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, [source.video_url]);

  // Paint loop: the same picture is shown on screen and recorded.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const paint = () => {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, REMIX_W, REMIX_H);
      for (const p of remixPlacements(modeRef.current, endedRef.current, REMIX_W, REMIX_H)) {
        const v = p.role === "source" ? srcRef.current : camRef.current;
        if (!v || !v.videoWidth) continue;
        const c = coverCrop(v.videoWidth, v.videoHeight, p.dest.w, p.dest.h);
        ctx.drawImage(v, c.x, c.y, c.w, c.h, p.dest.x, p.dest.y, p.dest.w, p.dest.h);
        if (p.role === "camera" && modeRef.current === "sequence" && !endedRef.current) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.strokeRect(p.dest.x, p.dest.y, p.dest.w, p.dest.h); }
      }
      frameRef.current = requestAnimationFrame(paint);
    };
    paint();
    return () => cancelAnimationFrame(frameRef.current);
  }, [ready]);

  // Closing mid-recording throws the clip away instead of handing it to the page behind.
  const cancelledRef = useRef(false);
  useEffect(() => { cancelledRef.current = false; return () => { cancelledRef.current = true; }; }, []);

  const stop = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    srcRef.current?.pause();
    setRecording(false);
  }, []);

  const start = async () => {
    const canvas = canvasRef.current, srcVideo = srcRef.current, stream = streamRef.current;
    if (!canvas || !srcVideo || !stream) return;
    if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") { toast.error("Recording isn't supported in this browser."); return; }
    try {
      const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ac = audioRef.current ?? new AudioCtor();
      audioRef.current = ac;
      await ac.resume();
      const dest = ac.createMediaStreamDestination();
      const original = ac.createMediaElementSource(srcVideo);
      original.connect(dest);
      original.connect(ac.destination); // so you can hear it while you perform
      const mic = micOn ? stream.getAudioTracks() : [];
      if (mic.length) ac.createMediaStreamSource(new MediaStream(mic)).connect(dest);

      const out = canvas.captureStream(30);
      dest.stream.getAudioTracks().forEach(t => out.addTrack(t));
      const mime = pickVideoMime();
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(out, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: VIDEO_BITRATE, audioBitsPerSecond: 128000 });
      rec.ondataavailable = e => e.data.size > 0 && chunks.push(e.data);
      rec.onstop = () => {
        if (cancelledRef.current) return;
        const type = rec.mimeType || mime || "video/webm";
        const file = new File([new Blob(chunks, { type })], `remix-${Date.now()}.${videoExt(type)}`, { type });
        onDone(file, modeRef.current);
      };
      endedRef.current = false;
      srcVideo.currentTime = 0;
      srcVideo.onended = () => { endedRef.current = true; if (modeRef.current === "side_by_side") stop(); };
      await srcVideo.play();
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
      setSecs(0);
      timerRef.current = setInterval(() => setSecs(s => { if (s + 1 >= MAX_REMIX_SECONDS) stop(); return s + 1; }), 1000);
    } catch {
      toast.error("Couldn't start recording. Try again.");
    }
  };

  const modeBtn = (m: RemixMode, label: string, Icon: typeof Columns2) => (
    <button key={m} type="button" disabled={recording} aria-pressed={mode === m} onClick={() => setMode(m)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold disabled:opacity-60 ${mode === m ? "bg-white text-black" : "bg-white/15 text-white"}`}>
      <Icon className="h-4 w-4" />{label}
    </button>
  );

  return createPortal(
    <div role="dialog" aria-label="Remix reel" className="fixed inset-0 z-[120] flex flex-col bg-black text-white">
      <div className="flex items-center gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" aria-label="Close Remix" onClick={() => { cancelledRef.current = true; stop(); onClose(); }}><X className="h-6 w-6" /></button>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">Remix @{source.username}</p>
        <button type="button" aria-label={micOn ? "Mute microphone" : "Turn microphone on"} disabled={recording} onClick={() => setMicOn(m => !m)} className="disabled:opacity-60">{micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}</button>
      </div>
      <div className="relative mx-auto flex min-h-0 w-full max-w-md flex-1 items-center justify-center p-3">
        <canvas ref={canvasRef} width={REMIX_W} height={REMIX_H} className="max-h-full max-w-full rounded-2xl bg-neutral-900 object-contain" style={{ aspectRatio: `${REMIX_W}/${REMIX_H}` }} />
        {/* source video elements stay in the page (hidden) so the browser keeps decoding them */}
        <video ref={camRef} muted playsInline className="pointer-events-none absolute h-px w-px opacity-0" />
        <video ref={srcRef} playsInline preload="auto" className="pointer-events-none absolute h-px w-px opacity-0" />
        {error && <p className="absolute inset-x-6 rounded-xl bg-black/80 p-4 text-center text-sm">{error}</p>}
        {!error && !ready && <p className="absolute text-sm text-white/80">Getting ready…</p>}
        {recording && <span className="absolute left-6 top-6 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold">● {secs}s</span>}
      </div>
      <div className="mx-auto w-full max-w-md space-y-3 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex gap-2">
          {modeBtn("side_by_side", "Side by side", Columns2)}
          {modeBtn("sequence", "Right after", ArrowRightFromLine)}
        </div>
        <p className="text-center text-[11px] text-white/60">
          {mode === "side_by_side" ? "You record next to the original until it ends." : "The original plays first, then it's your turn. Tap stop when you're done."} Headphones give the best sound.
        </p>
        <div className="flex justify-center">
          {recording
            ? <button type="button" aria-label="Stop recording" onClick={stop} className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-red-600"><Square className="h-6 w-6 fill-white" /></button>
            : <button type="button" aria-label="Start recording" disabled={!ready || !!error} onClick={() => void start()} className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-red-600 disabled:opacity-40"><Circle className="h-6 w-6 fill-white" /></button>}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default RemixRecorder;
