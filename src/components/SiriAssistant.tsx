import { noteTurn } from "@/services/auroraPersona";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Mic, MicOff, Keyboard, Square, Minus, Wand2, Share2 } from "lucide-react";
import { magicOn, useMagic, setMagic, SILLY_PROMPT, sillyOpener, shareSilly } from "@/lib/magicMode";
import { toast } from "sonner";
import { Capacitor } from "@capacitor/core";
import { useNavigate } from "react-router-dom";
import AuroraAura from "./AuroraAura";
import AuroraDock from "./AuroraDock";
import { authHeader } from "@/utils/authFetch";
import { Button } from "@/components/ui/button";
import { parseIntent, runAction, splitAction } from "@/utils/auroraActions";
import { earsUsed, warmSpeech, prepareSpeech, listen, speakAurora, stopSpeaking, canListen, type Listener } from "@/lib/auroraSpeech";

const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/prime-ai-chat`;

type Msg = { role: "user" | "assistant"; content: string };
type Phase = "idle" | "listening" | "thinking" | "speaking";

interface Props {
  open: boolean;
  onClose: () => void;
  onOpenTextChat?: () => void;
  /** Assistant window over the home screen: pages open in the full app, and there is no minimize. */
  overlay?: boolean;
  externalNavigate?: (to: string | number) => void;
}

/**
 * Siri-style real-time voice assistant.
 * Continuous speech recognition -> streamed AI reply -> spoken response,
 * then automatically resumes listening for a natural back-and-forth.
 */
const SiriAssistant = ({ open, onClose, onOpenTextChat, overlay, externalNavigate }: Props) => {
  const [phase, setPhase] = useState<Phase>("idle");
  const [intensity, setIntensity] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const [debug, setDebug] = useState("");
  const [hud, setHud] = useState("");
  useEffect(() => {
    if (!overlay) return;
    void (async () => { try { const { App } = await import("@capacitor/app"); setHud(`v${(await App.getInfo()).build}`); } catch { setHud("web"); } })();
  }, [overlay]);
  const [minimized, setMinimized] = useState(false);
  const magic = useMagic();
  const toggleMagic = () => {
    const on = !magic; setMagic(on);
    if (on) { const q = sillyOpener(); setReply(q); busyRef.current = true; speak(q, () => { busyRef.current = false; if (wantListeningRef.current) startRecognition(); }); }
    else { setReply("Magic mode off. Back to being sensible. Mostly."); }
  };
  const shareLine = async () => { const r = await shareSilly(reply); toast[r === "failed" ? "error" : "success"](r === "shared" ? "Shared!" : r === "copied" ? "Copied. Paste it anywhere!" : "Couldn't share that"); };
  /** Phone/PC commands act outside the app, so Aurora tucks into the left-edge orb instead of covering the screen. */
  const dockIfRemote = (a: { type?: string } | null | undefined) => { if (!overlay && a && (a.type === "device" || a.type === "pc")) setMinimized(true); };
  useEffect(() => { if (!open) setMinimized(false); }, [open]);
  const [history, setHistory] = useState<Msg[]>([]);
  const navigate = useNavigate();

  const recognitionRef = useRef<Listener | null>(null);
  const speakGenRef = useRef(0);
  const halt = () => { speakGenRef.current++; stopSpeaking(); };
  const pendingRef = useRef<{ action: Parameters<typeof runAction>[0]; say: string } | null>(null);
  const wantListeningRef = useRef(false);
  const phaseRef = useRef<Phase>("idle");
  const busyRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>();

  const setPhaseSafe = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  /* ---------------- mic level meter (drives orb reactivity) ---------------- */
  const startMeter = useCallback(async () => {
    if (audioCtxRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setIntensity((prev) => prev * 0.6 + (avg / 180) * 0.4);
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      toast.error("Microphone access is needed for voice chat");
    }
  }, []);

  const stopMeter = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setIntensity(0);
  }, []);

  /* ---------------- Aurora's voice (a woman's, native on Android) ---------------- */
  const speak = useCallback((text: string, onDone: () => void) => {
    if (!text.trim()) { onDone(); return; }
    setPhaseSafe("speaking");
    void speakAurora(text, () => setPhaseSafe("speaking")).catch(() => undefined).finally(onDone);
  }, []);

  /* ---------------- recognition control ---------------- */
  const stopRecognition = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {}
    recognitionRef.current = null;
  }, []);

  const askAI = useCallback(
    async (text: string) => {
      busyRef.current = true;
      stopRecognition();
      setPhaseSafe("thinking");
      setReply("");

      // Instant local commands: "open movies", "go back", "scroll down"...
      const lower = text.toLowerCase().replace(/^(hey |hi |ok |okay )?aurora[, ]*/i, "").trim();
      const done = (line: string) => {
        setReply(line);
        speak(line, () => {
          busyRef.current = false;
          if (wantListeningRef.current) startRecognition();
          else setPhaseSafe("idle");
        });
      };
      // a call or text waits for a spoken yes/no before anything happens
      if (pendingRef.current) {
        const p = pendingRef.current; pendingRef.current = null;
        const yes = /^(yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|confirm|please do|affirmative|correct)\b/i.test(lower);
        if (yes) { const problem = await runAction(p.action, (externalNavigate ?? navigate) as never).catch(() => "Sorry, I couldn't do that."); dockIfRemote(p.action); done(problem ?? p.say); return; }
        done("Okay, cancelled."); return;
      }
      const intent = parseIntent(text);
      if (intent?.action && intent.confirm) {
        pendingRef.current = { action: intent.action, say: intent.say };
        const ask = `${intent.say.replace(/\.$/, "")}. Say yes to confirm.`;
        setReply(ask);
        speak(ask, () => { busyRef.current = false; if (wantListeningRef.current) startRecognition(); else setPhaseSafe("idle"); });
        return;
      }
      if (intent?.stop) { halt(); busyRef.current = false; if (wantListeningRef.current) startRecognition(); else setPhaseSafe("idle"); return; }
      if (intent?.action) {
        const problem = await runAction(intent.action, (externalNavigate ?? navigate) as never).catch(() => "Sorry, I couldn't do that."); dockIfRemote(intent.action);
        done(problem ?? intent.say);
        return;
      }

      const userMsg: Msg = { role: "user", content: text };
      const convo = [...(magicOn() ? [{ role: "system", content: SILLY_PROMPT }] : []), ...[...history, userMsg].slice(-16)] as Msg[];
      let full = "";
      // Speak each finished sentence while the rest is still being written, so Aurora starts talking straight away.
      let spokenLen = 0, streamedAny = false, chain: Promise<void> = Promise.resolve();
      const gen = ++speakGenRef.current;
      const sayNow = (sentence: string) => {
        streamedAny = true;
        prepareSpeech(sentence); // download her voice for this sentence while the previous one is playing
        chain = chain.then(() => (speakGenRef.current === gen ? speakAurora(sentence, () => setPhaseSafe("speaking")).catch(() => undefined) : undefined));
      };
      try {
        const resp = await fetch(CHAT_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: await authHeader() },
          body: JSON.stringify({ messages: convo, mode: "voice" }),
        });
        if (!resp.ok) {
          const e = await resp.json().catch(() => ({}));
          throw new Error(e.error || `Error ${resp.status}`);
        }
        const reader = resp.body?.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        while (reader) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf("\n")) !== -1) {
            let line = buf.slice(0, nl);
            buf = buf.slice(nl + 1);
            if (line.endsWith("\r")) line = line.slice(0, -1);
            if (!line.startsWith("data: ")) continue;
            const json = line.slice(6).trim();
            if (json === "[DONE]") break;
            try {
              const delta = JSON.parse(json).choices?.[0]?.delta?.content;
              if (delta) {
                full += delta;
                const visible = splitAction(full).text;
                setReply(visible);
                if (!full.trimStart().startsWith("[[")) {
                  // speak each sentence as soon as it ends; a long sentence is spoken up to its last comma
                  const rest = visible.slice(spokenLen);
                  const m = rest.match(/^([\s\S]*?[.!?])\s/) ?? (rest.length > 90 ? rest.match(/^([\s\S]{40,}[,;:])\s/) : null);
                  if (m) { spokenLen += m[0].length; sayNow(m[1]); }
                }
              }
            } catch {}
          }
        }
      } catch (e: any) {
        full = e?.message || "Sorry, I couldn't reach my brain just now.";
        setReply(full);
      }

      void noteTurn(text);
      const parsed = splitAction(full);
      let spoken = parsed.text.trim();
      const a = parsed.action as { type?: string; cmd?: unknown } | null;
      const risky = !!a && ((a.type === "device" && (a.cmd === "call" || a.cmd === "sms" || a.cmd === "whatsapp")) || (a.type === "pc" && ["shutdown", "restart", "sleep"].includes(String((a.cmd as { type?: string })?.type))));
      if (parsed.action && risky) {
        pendingRef.current = { action: parsed.action, say: spoken || "Done." };
        const ask = `${(spoken || "Okay").replace(/[.!]$/, "")}. Say yes to confirm.`;
        setReply(ask); setHistory([...convo, { role: "assistant" as const, content: ask }].slice(-16));
        speak(ask, () => { busyRef.current = false; if (wantListeningRef.current) startRecognition(); else setPhaseSafe("idle"); });
        return;
      }
      if (parsed.action) {
        const problem = await runAction(parsed.action, (externalNavigate ?? navigate) as never).catch(() => "Sorry, I couldn't do that."); dockIfRemote(parsed.action);
        if (problem) spoken = problem;
        if (!spoken) spoken = "Done.";
        setReply(spoken);
      }
      setHistory([...convo, { role: "assistant" as const, content: spoken }].slice(-16));
      const afterSpeech = () => {
        busyRef.current = false;
        if (wantListeningRef.current) startRecognition();
        else setPhaseSafe("idle");
      };
      if (streamedAny && !parsed.action) {
        const rest = spoken.slice(spokenLen).trim();
        if (rest) sayNow(rest);
        setPhaseSafe("speaking");
        void chain.finally(afterSpeech);
      } else {
        speak(spoken, afterSpeech);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [history, navigate, speak, stopRecognition],
  );

  const diag = async (code: string) => {
    let build = "web";
    try { if (Capacitor.isNativePlatform()) { const { App } = await import("@capacitor/app"); build = `v${(await App.getInfo()).build}`; } } catch { /* ignore */ }
    setDebug(`${code} · ${earsUsed} · ${build}`);
  };
  const startRecognition = useCallback(() => {
    if (!canListen()) {
      setNote("This browser can't listen. Try Chrome or Edge, or use the Android app.");
      return;
    }
    if (busyRef.current) return;
    try { recognitionRef.current?.stop(); } catch {}
    setPhaseSafe("listening");
    let mine: Listener | null = null;
    void listen({
      continuous: true,
      onReady: () => setNote(""),
      onLevel: (v) => setIntensity(v),
      onPartial: (t) => { setTranscript(t); setNote(""); },
      onFinal: (t) => { if (!busyRef.current) askAI(t); },
      onError: (err) => {
        const why: Record<string, string> = {
          "not-allowed": "Microphone is blocked. Allow microphone access for Primegram in your browser or phone settings, then tap the orb.",
          "service-not-allowed": "Speech recognition is blocked. Allow microphone access, then tap the orb.",
          "audio-capture": "No microphone found.",
          network: "I couldn't reach the speech service. Check your internet connection and tap the orb.",
          "stt-failed": "I couldn't make out what you said. Tap the orb and try again.",
          unsupported: "This browser can't listen. Try Chrome or Edge, or use the Android app.",
          "update-app": "Voice needs the newest Primegram app. Install the latest APK from primegramx.co.ke/primegram.apk, then open Aurora again.",
          "no-service": "This phone has no speech recognition service. Install or enable the Google app (Google Speech Services), then try again.",
          "no-start": "The microphone didn't start. Check Primegram has Microphone permission in Android Settings → Apps → Primegram → Permissions, and that no other app is using the mic.",
          "start-failed": "Couldn't start the microphone. Tap the orb to try again.",
        };
        if (err === "no-speech" || err === "aborted") return;
        void diag(err);
        if (err.startsWith("stt: ")) { setNote(err.slice(5)); return; }
        setNote(why[err] ?? `Voice problem — ${err}. Tap the orb to retry.`);
        if (err === "not-allowed" || err === "service-not-allowed" || err === "unsupported" || err === "update-app") { wantListeningRef.current = false; setPhaseSafe("idle"); }
      },
      onEnd: () => {
        // keep the conversation going: listen again unless Aurora is busy answering
        if (recognitionRef.current === mine && wantListeningRef.current && !busyRef.current) {
          setTimeout(() => { if (wantListeningRef.current && !busyRef.current) startRecognition(); }, 300);
        }
      },
    }).then((l) => { mine = l; recognitionRef.current = l; });
  }, [askAI]);

  const beginSession = useCallback(() => {
    // Siri-style chime when she starts listening (the Android assistant window plays its own natively)
    if (!overlay || !Capacitor.isNativePlatform()) { try { const a = new Audio("/aurora/chime.wav"); a.volume = 0.7; void a.play().catch(() => undefined); } catch { /* ignore */ } }
    wantListeningRef.current = true;
    // Start recognition synchronously inside the tap so the browser keeps the user gesture
    startRecognition();
    // Level meter is cosmetic; start it after recognition has claimed the mic
    if (!Capacitor.isNativePlatform()) setTimeout(() => { startMeter(); }, 600);
  }, [startMeter, startRecognition, overlay]);

  const endSession = useCallback(() => {
    wantListeningRef.current = false;
    busyRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {}
    recognitionRef.current = null;
    halt();
    stopMeter();
    setPhaseSafe("idle");
  }, [stopMeter]);

  // Auto-start the live session when opened
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("aurora:overlay", { detail: open }));
    if (open) {
      warmSpeech();
      setTranscript("");
      setReply("");
      setNote("");
      const w = window as unknown as { __auroraWake?: string };
      const woke = w.__auroraWake !== undefined; const first = w.__auroraWake?.trim(); w.__auroraWake = undefined;
      if (first) { wantListeningRef.current = true; setTimeout(() => askAI(first), 400); }
      else if (woke) { wantListeningRef.current = true; busyRef.current = true; setReply("Yes?"); speak("Yes?", () => { busyRef.current = false; startRecognition(); }); } // audible "I'm listening"
      else beginSession();
    } else {
      endSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => endSession(), [endSession]);

  const label =
    phase === "listening"
      ? "Listening…"
      : phase === "thinking"
        ? "Thinking…"
        : phase === "speaking"
          ? "Speaking…"
          : magic ? "Magic mode 🦆" : "Tap the orb to talk";

  const aState = phase === "listening" ? "listening" : phase === "speaking" ? "speaking" : phase === "thinking" ? "thinking" : "idle";
  const toggleMic = () => (wantListeningRef.current ? endSession() : beginSession());
  if (open && minimized) return <AuroraDock onRestore={() => setMinimized(false)} state={aState} level={intensity} />;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          role="dialog" aria-label="Aurora assistant"
          className="pointer-events-none fixed inset-0 z-[70]"
        >
          {/* Siri-style glow around the screen edge; the app stays visible and usable behind it */}
          <style>{`
            @keyframes aurora-edge { 0% { filter: hue-rotate(0deg) } 100% { filter: hue-rotate(360deg) } }
            @keyframes aurora-edge-pulse { 0%,100% { opacity: .75 } 50% { opacity: 1 } }
          `}</style>
          <div className="absolute inset-0" style={{
            boxShadow: `inset 0 0 ${phase === "listening" ? 38 + Math.min(40, intensity * 90) : 30}px 6px rgba(124,92,255,.75), inset 0 0 90px 10px rgba(34,211,238,.35), inset 0 0 140px 14px rgba(217,70,239,.25)`,
            animation: "aurora-edge 6s linear infinite, aurora-edge-pulse 2.4s ease-in-out infinite",
            transition: "box-shadow .15s ease-out",
          }} />
          {overlay && <div className="pointer-events-auto absolute inset-0" aria-hidden onClick={() => { endSession(); onClose(); }} />}
          <div className="absolute inset-x-0 bottom-0 flex justify-center px-3" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
            <motion.div
              initial={{ y: 80, opacity: 0, scale: 0.95 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 80, opacity: 0 }}
              transition={{ type: "spring", stiffness: 320, damping: 28 }}
              className="pointer-events-auto flex w-full max-w-md items-center gap-3 aurora-glass rounded-[2rem] p-3 pr-4"
            >
              <button onClick={toggleMic} aria-label={wantListeningRef.current ? "Mute microphone" : "Start listening"} className="shrink-0">
                <AuroraAura size={76} level={phase === "speaking" ? 0.5 : intensity} state={aState} />
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-white/50">{label}</p>
                <div className="max-h-[22dvh] overflow-y-auto break-words">
                  {transcript && !reply && <p className="text-sm italic text-white/80">“{transcript}”</p>}
                  {reply ? <p className="text-sm leading-snug text-white">{reply}</p> : !transcript && !note && <p className="text-sm text-white/60">{phase === "idle" ? "Tap the orb to talk" : "Go ahead, I'm listening"}</p>}
                  {note && <p className="mt-1 text-xs text-amber-300">{note}</p>}
                  {note && debug && <p className="mt-0.5 text-[10px] text-white/40">{debug}</p>}
                  {overlay && hud && <p className="mt-0.5 text-[10px] text-white/30">{hud} · {earsUsed} · {phase}</p>}
                </div>
              </div>
              <div className="flex shrink-0 flex-col gap-1.5">
                <button onClick={toggleMagic} aria-label={magic ? "Turn magic mode off" : "Turn magic mode on"} aria-pressed={magic} className={`flex h-8 w-8 items-center justify-center rounded-full ${magic ? "bg-fuchsia-500/70 shadow-[0_0_14px_rgba(217,70,239,.8)]" : "bg-white/10"}`}><Wand2 className="h-3.5 w-3.5" /></button>
                {magic && reply && <button onClick={() => void shareLine()} aria-label="Share this" className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10"><Share2 className="h-3.5 w-3.5" /></button>}
                <button onClick={() => { halt(); busyRef.current = false; if (wantListeningRef.current) startRecognition(); else setPhaseSafe("idle"); }} aria-label="Stop speaking" className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10"><Square className="h-3.5 w-3.5" /></button>
                {!overlay && <button onClick={() => setMinimized(true)} aria-label="Minimize to orb" className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10"><Minus className="h-4 w-4" /></button>}
                <button onClick={() => { endSession(); onClose(); }} aria-label="Close assistant" className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10"><X className="h-4 w-4" /></button>
              </div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default SiriAssistant;
