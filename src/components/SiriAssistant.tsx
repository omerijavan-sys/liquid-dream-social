import { noteTurn } from "@/services/auroraPersona";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { magicOn, useMagic, setMagic, SILLY_PROMPT } from "@/lib/magicMode";
import { wakeChime } from "@/lib/auroraChime";
import { toast } from "sonner";
import { Capacitor } from "@capacitor/core";
import { useNavigate } from "react-router-dom";
import AuroraAura from "./AuroraAura";
import AuroraDock from "./AuroraDock";
import { authHeader } from "@/utils/authFetch";
import { Button } from "@/components/ui/button";
import { parseIntent, runAction, splitAction } from "@/utils/auroraActions";
import { watchForBargeIn } from "@/lib/bargeIn";
import { thinkChime } from "@/lib/auroraChime";
import { onSpeechLevel, speakFiller, earsUsed, lastErrorDetail, warmSpeech, prepareSpeech, listen, speakAurora, stopSpeaking, canListen, type Listener } from "@/lib/auroraSpeech";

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
const WAKE = /\b(?:(?:hey|hi|okay|ok|hello)[ ,]+)?aurora\b[ ,.!?:-]*/i;
const SiriAssistant = ({ open, onClose, onOpenTextChat, overlay, externalNavigate }: Props) => {
  const [phase, setPhase] = useState<Phase>("idle");
  const [intensity, setIntensity] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const [minimized, setMinimized] = useState(false);
  const magic = useMagic();
  /** Phone/PC commands act outside the app, so Aurora tucks into the left-edge orb instead of covering the screen. */
  const dockIfRemote = (a: { type?: string } | null | undefined) => { if (!overlay && a && (a.type === "device" || a.type === "pc")) setMinimized(true); };
  useEffect(() => { if (!open) setMinimized(false); }, [open]);
  const [history, setHistory] = useState<Msg[]>([]);
  const navigate = useNavigate();

  const recognitionRef = useRef<Listener | null>(null);
  const speakGenRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const halt = () => { speakGenRef.current++; stopSpeaking(); };
  const pendingRef = useRef<{ action: Parameters<typeof runAction>[0]; say: string } | null>(null);
  const wantListeningRef = useRef(false);
  const answeredRef = useRef(false);      // she has answered at least once this session
  const lastAnswerRef = useRef(0);        // when the last answer finished: a short follow-up window needs no wake word
  const wokeRef = useRef(false);          // "Hey Aurora" was just heard: the next thing said is the command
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
  const speak = useCallback((text: string, onDone: () => void, reveal?: string) => {
    if (!text.trim()) { onDone(); return; }
    const gen = speakGenRef.current;
    setPhaseSafe("speaking");
    void speakAurora(text, () => { setPhaseSafe("speaking"); if (reveal !== undefined) setReply(reveal); }).catch(() => undefined).finally(() => { if (speakGenRef.current !== gen) return; lastAnswerRef.current = Date.now(); onDone(); });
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
      answeredRef.current = true; wokeRef.current = false;
      stopRecognition();
      setPhaseSafe("thinking");
      setReply("");
      thinkChime();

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
      if (/\bmagic mode\b/.test(lower) && !pendingRef.current) {
        const off = /\b(off|stop|disable|end)\b/.test(lower); setMagic(!off);
        done(off ? "Magic mode off. Back to being sensible. Mostly." : "Magic mode on. Quack. Would you rather fight one horse-sized duck, or a hundred duck-sized horses?"); return;
      }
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
      // her words appear as each sentence starts being spoken, so the text and the voice stay together
      const sayNow = (sentence: string, upTo: number) => {
        streamedAny = true; clearTimeout(fillerT);
        prepareSpeech(sentence); // download her voice for this sentence while the previous one is playing
        chain = chain.then(() => (speakGenRef.current === gen ? speakAurora(sentence, () => { setPhaseSafe("speaking"); if (speakGenRef.current === gen) setReply(splitAction(full).text.slice(0, upTo)); }).catch(() => undefined) : undefined));
      };
      // if the answer takes more than ~1.2 s, a short "one sec" keeps her feeling alive
      const fillerT = window.setTimeout(() => { if (!streamedAny && speakGenRef.current === gen && !ctrlRef.aborted) speakFiller(); }, 1200);
      const ctrl = new AbortController(); abortRef.current = ctrl; const ctrlRef = ctrl.signal;
      try {
        const resp = await fetch(CHAT_URL, {
          signal: ctrl.signal,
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
                if (!full.trimStart().startsWith("[[")) {
                  // speak each sentence as soon as it ends; a long sentence is spoken up to its last comma
                  const rest = visible.slice(spokenLen);
                  const m = rest.match(/^([\s\S]*?[.!?])\s/) ?? (rest.length > 90 ? rest.match(/^([\s\S]{40,}[,;:])\s/) : null);
                  if (m) { spokenLen += m[0].length; sayNow(m[1], spokenLen); }
                }
              }
            } catch {}
          }
        }
      } catch (e: any) {
        if (ctrl.signal.aborted) return; // interrupted: she stopped on purpose, say nothing
        full = e?.message || "Sorry, I couldn't reach my brain just now.";
        setReply(full);
      }
      clearTimeout(fillerT);
      if (ctrl.signal.aborted || speakGenRef.current !== gen) return;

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
        if (speakGenRef.current !== gen) return; // she was interrupted: the new turn already took over
        lastAnswerRef.current = Date.now();
        busyRef.current = false;
        if (wantListeningRef.current) startRecognition();
        else setPhaseSafe("idle");
      };
      if (streamedAny && !parsed.action) {
        const rest = spoken.slice(spokenLen).trim();
        if (rest) sayNow(rest, spoken.length);
        setPhaseSafe("speaking");
        void chain.finally(afterSpeech);
      } else {
        speak(spoken, afterSpeech, spoken);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [history, navigate, speak, stopRecognition],
  );

  // while she speaks, the orb follows the real loudness of her voice
  useEffect(() => { onSpeechLevel((v) => { if (phaseRef.current === "speaking") setIntensity(v); }); return () => onSpeechLevel(null); }, []);

  /* ---------------- talk to interrupt ---------------- */
  const bargeRef = useRef<() => void>(() => undefined);
  bargeRef.current = () => {
    abortRef.current?.abort();      // stop the answer still being written
    halt();                         // stop her voice and drop the queued sentences
    busyRef.current = false;
    wantListeningRef.current = true;
    wokeRef.current = true;         // whatever is said next is for her, no wake word needed
    answeredRef.current = true;
    setPhaseSafe("listening");
    startRecognition();
  };
  useEffect(() => {
    if (phase !== "speaking") return;
    let stop: (() => void) | null = null, dead = false;
    void watchForBargeIn(() => bargeRef.current()).then((s) => { if (dead) s(); else stop = s; });
    return () => { dead = true; stop?.(); };
  }, [phase]);

  /** After she has answered and a few seconds pass, she waits quietly until she hears "Hey Aurora" again. */
  const isPassive = () => answeredRef.current && !wokeRef.current && Date.now() - lastAnswerRef.current > 6000;
  const startRecognition = useCallback(() => {
    if (!canListen()) {
      setNote("Voice isn't supported here");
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
      onPartial: (t) => {
        setNote("");
        if (isPassive() && WAKE.test(t) && !wokeRef.current) { wokeRef.current = true; wakeChime(); halt(); }
        if (!isPassive()) setTranscript(t);
      },
      onFinal: (t) => {
        if (busyRef.current) return;
        const m = t.match(WAKE);
        if (isPassive() && !m) return; // not for Aurora: keep waiting for "Hey Aurora"
        if (m && !wokeRef.current) { wakeChime(); halt(); }
        const cmd = (m ? t.slice((m.index ?? 0) + m[0].length) : t).trim();
        if (m && cmd.length < 2) { wokeRef.current = true; setTranscript(""); return; } // just the wake word: the next phrase is the command
        askAI(cmd || t);
      },
      onError: (err) => {
        const why: Record<string, string> = {
          "not-allowed": "Mic blocked · Tap to retry", "service-not-allowed": "Mic blocked · Tap to retry",
          "audio-capture": "Mic unavailable · Tap to retry", "no-start": "Mic unavailable · Tap to retry", "start-failed": "Mic unavailable · Tap to retry",
          network: "No connection · Tap to retry", "stt-failed": "Didn't catch that · Tap to retry",
          unsupported: "Voice isn't supported here", "update-app": "Update Primegram for voice", "no-service": "Turn on Google speech · Tap to retry",
        };
        if (err === "no-speech" || err === "aborted") return;
        if (err.startsWith("stt: ")) { setNote("Didn't catch that · Tap to retry"); return; }
        const base = why[err] ?? "Mic problem";
        const detail = lastErrorDetail && /not-allowed|audio-capture|start-failed|no-service|unavailable|problem/i.test(base + err) ? ` (${lastErrorDetail})` : "";
        setNote(base.replace(" · Tap to retry", "") + detail + " · Tap to retry");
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
    if (!overlay || !Capacitor.isNativePlatform()) { wakeChime(); }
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

  const [, setTick] = useState(0);
  useEffect(() => { if (!open) return; const t = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(t); }, [open]);

  const passive = isPassive();
  const status =
    note ? note
    : phase === "thinking" ? "Thinking…"
    : phase === "speaking" ? (reply || "Speaking…")
    : phase === "listening" ? (passive ? "Hey Aurora · Listening…" : transcript ? `“${transcript}”` : "Listening… Tap to speak")
    : "Tap to speak";

  const aState = phase === "listening" ? "listening" : phase === "speaking" ? "speaking" : phase === "thinking" ? "thinking" : "idle";
  /** Tap the orb: cut her off if she is talking, otherwise start or stop listening. */
  const toggleMic = () => {
    if (phase === "speaking" || phase === "thinking") { halt(); busyRef.current = false; wokeRef.current = true; if (wantListeningRef.current) startRecognition(); else beginSession(); return; }
    if (note || !wantListeningRef.current) { setNote(""); wokeRef.current = true; beginSession(); return; }
    endSession();
  };
  if (open && minimized) return <AuroraDock onRestore={() => setMinimized(false)} state={aState} level={intensity} />;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          role="dialog" aria-label="Aurora assistant"
          className="pointer-events-none fixed inset-0 z-[70]"
        >
          {/* tap anywhere outside the pill to close; the screen behind stays 100% clear */}
          {overlay && <div className="pointer-events-auto absolute inset-0" aria-hidden onClick={() => { endSession(); onClose(); }} />}
          <div className="absolute inset-x-0 bottom-0 flex justify-center px-3" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
            <motion.div
              initial={{ y: 80, opacity: 0, scale: 0.95 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 80, opacity: 0 }}
              transition={{ type: "spring", stiffness: 320, damping: 28 }}
              drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_, i) => { if (i.offset.y > 50 || i.velocity.y > 500) { endSession(); onClose(); } }}
              className="pointer-events-auto flex h-[88px] w-full max-w-md items-center gap-3 px-3"
              style={{ borderRadius: 24, background: "rgba(20,20,30,0.45)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)", border: "1px solid rgba(255,255,255,0.12)", boxShadow: "0 8px 30px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.22)" }}
            >
              <button onClick={toggleMic} aria-label="Aurora: tap to talk or stop" className="shrink-0">
                <AuroraAura size={64} level={phase === "listening" || phase === "speaking" ? Math.max(0.15, intensity) : 0} state={aState} />
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-sky-200/60">Aurora</p>
                <p className={`truncate text-[15px] font-medium leading-tight ${note ? "text-amber-200" : "text-white"}`}>{status}</p>
              </div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
export default SiriAssistant;
