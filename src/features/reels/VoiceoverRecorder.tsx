import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Mic, Square, RotateCcw, Check, Play, Pause } from "lucide-react";
import { toast } from "sonner";
import { DEFAULT_ORIGINAL_PERCENT, pickAudioMime, toGain, type Voiceover } from "./voiceover";

/** Record narration while the reel plays, then choose how loud the original sound stays underneath. */
const VoiceoverRecorder = ({ file, onClose, onDone }: { file: File; onClose: () => void; onDone: (v: Voiceover) => void }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const voiceRef = useRef<HTMLAudioElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const [videoUrl] = useState(() => URL.createObjectURL(file));
  const [voice, setVoice] = useState<{ blob: Blob; url: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [original, setOriginal] = useState(DEFAULT_ORIGINAL_PERCENT);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => { streamRef.current?.getTracks().forEach(t => t.stop()); URL.revokeObjectURL(videoUrl); }, [videoUrl]);
  useEffect(() => () => { if (voice) URL.revokeObjectURL(voice.url); }, [voice]);
  useEffect(() => { if (videoRef.current && voice) videoRef.current.volume = toGain(original); }, [original, voice]);

  const start = async () => {
    const video = videoRef.current;
    if (!video || typeof MediaRecorder === "undefined") { toast.error("Recording isn't supported in this browser."); return; }
    try {
      streamRef.current ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch { setError("Allow microphone access to record a voiceover."); return; }
    const mime = pickAudioMime();
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(streamRef.current, mime ? { mimeType: mime } : undefined);
    rec.ondataavailable = e => e.data.size > 0 && chunks.push(e.data);
    rec.onstop = () => {
      const type = rec.mimeType || mime || "audio/webm";
      const blob = new Blob(chunks, { type });
      setVoice({ blob, url: URL.createObjectURL(blob) });
      video.pause(); setRecording(false);
    };
    video.currentTime = 0; video.volume = toGain(original); video.onended = () => { if (rec.state !== "inactive") rec.stop(); };
    await video.play().catch(() => undefined);
    rec.start(); recRef.current = rec; setRecording(true);
  };
  const stop = () => { const r = recRef.current; if (r && r.state !== "inactive") r.stop(); };
  const redo = () => { setVoice(null); setPlaying(false); videoRef.current?.pause(); };
  const toggleReview = async () => {
    const v = videoRef.current, a = voiceRef.current;
    if (!v || !a) return;
    if (playing) { v.pause(); a.pause(); setPlaying(false); return; }
    v.currentTime = 0; a.currentTime = 0; v.volume = toGain(original);
    v.onended = () => { a.pause(); setPlaying(false); };
    await Promise.all([v.play(), a.play()]).catch(() => undefined);
    setPlaying(true);
  };

  return createPortal(
    <div role="dialog" aria-label="Record voiceover" className="fixed inset-0 z-[120] flex flex-col bg-black text-white">
      <div className="flex items-center gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" aria-label="Close voiceover" onClick={() => { stop(); onClose(); }}><X className="h-6 w-6" /></button>
        <p className="flex-1 text-sm font-semibold">Voiceover</p>
      </div>
      <div className="relative mx-auto flex min-h-0 w-full max-w-md flex-1 items-center justify-center p-3">
        <video ref={videoRef} src={videoUrl} playsInline className="max-h-full max-w-full rounded-2xl bg-neutral-900" />
        {voice && <audio ref={voiceRef} src={voice.url} preload="auto" />}
        {recording && <span className="absolute left-6 top-6 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold">● Recording</span>}
        {error && <p className="absolute inset-x-6 rounded-xl bg-black/80 p-4 text-center text-sm">{error}</p>}
      </div>
      <div className="mx-auto w-full max-w-md space-y-3 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {voice ? (
          <>
            <label className="flex items-center gap-3 text-xs">Original sound
              <input type="range" min={0} max={100} value={original} onChange={e => setOriginal(Number(e.target.value))} aria-label="Original sound level" className="flex-1" />
              <span className="w-9 text-right tabular-nums">{original}%</span>
            </label>
            <div className="flex items-center justify-center gap-4">
              <button type="button" onClick={redo} className="flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold"><RotateCcw className="h-4 w-4" />Redo</button>
              <button type="button" aria-label={playing ? "Pause preview" : "Preview with voiceover"} onClick={() => void toggleReview()} className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15">{playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}</button>
              <button type="button" onClick={() => onDone({ blob: voice.blob, videoVol: toGain(original) })} className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black"><Check className="h-4 w-4" />Use</button>
            </div>
          </>
        ) : (
          <>
            <p className="text-center text-[11px] text-white/60">Talk while the reel plays. Headphones keep the original sound out of your voice.</p>
            <div className="flex justify-center">
              {recording
                ? <button type="button" aria-label="Stop recording" onClick={stop} className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-red-600"><Square className="h-6 w-6 fill-white" /></button>
                : <button type="button" aria-label="Start recording voiceover" onClick={() => void start()} className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-red-600"><Mic className="h-6 w-6" /></button>}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default VoiceoverRecorder;
