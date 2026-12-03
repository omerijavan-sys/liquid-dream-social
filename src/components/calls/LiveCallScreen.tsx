import { useCallback, useEffect, useRef, useState } from "react";
import { Phone, PhoneOff, MicOff, Mic, UserRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { askAurora } from "@/services/auroraChatAi";
import { listen, onSpeechLevel, speakAurora, stopSpeaking, type Listener } from "@/lib/auroraSpeech";
import {
  asTranscript, controlCarrierCall, getLog, inAppInstruction, openingLine, saveInAppLog, summarizeCall,
  type CallLine, type CallSettings,
} from "@/services/callAssistant";
import type { CallSession } from "./OutboundLauncher";

interface Props { session: CallSession; settings: CallSettings; owner: string; uid: string; onClose: () => void }
type Phase = "connecting" | "speaking" | "listening" | "thinking" | "paused" | "ended";

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const LABEL: Record<Phase, string> = { connecting: "Connecting…", speaking: "Aurora is speaking", listening: "Listening…", thinking: "Thinking…", paused: "Aurora is paused", ended: "Call ended" };

/** Live call: timer, transcript bubbles, a waveform, and Take Over / Mute / End. Works for in-app (free) and real phone calls. */
const LiveCallScreen = ({ session, settings, owner, uid, onClose }: Props) => {
  const carrier = session.mode === "carrier";
  const [lines, setLines] = useState<CallLine[]>([]);
  const [phase, setPhase] = useState<Phase>("connecting");
  const [secs, setSecs] = useState(0);
  const [level, setLevel] = useState(0);
  const [muted, setMuted] = useState(false);
  const [tookOver, setTookOver] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  const linesRef = useRef<CallLine[]>([]); const mutedRef = useRef(false); const tookRef = useRef(false); const aliveRef = useRef(true);
  const listenerRef = useRef<Listener | null>(null); const startedAt = useRef(new Date().toISOString()); const bottom = useRef<HTMLDivElement>(null);
  const push = useCallback((who: CallLine["who"], text: string) => {
    const l = { who, text, at: new Date().toISOString() }; linesRef.current = [...linesRef.current, l]; setLines(linesRef.current);
  }, []);

  useEffect(() => { const t = setInterval(() => setSecs((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [lines]);
  useEffect(() => { onSpeechLevel((v) => setLevel(v)); return () => onSpeechLevel(null); }, []);

  /* ---------- in-app (free) engine: Aurora talks and listens through this device ---------- */
  const rule = settings.approvedContacts.find((c) => c.name.toLowerCase() === session.name.toLowerCase())?.customRule;
  const hear = useCallback(async () => {
    if (!aliveRef.current) return;
    setPhase(tookRef.current || mutedRef.current ? "paused" : "listening");
    try {
      listenerRef.current = await listen({
        onLevel: (v) => setLevel(v),
        onFinal: (text) => void heard(text),
        onError: () => { if (aliveRef.current) setTimeout(() => void hear(), 1500); },
        onEnd: () => { if (aliveRef.current && !busyRef.current) setTimeout(() => void hear(), 250); },
      });
    } catch { toast.error("Couldn't open the microphone for the call."); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const busyRef = useRef(false);
  const say = useCallback(async (text: string) => {
    push("aurora", text);
    if (mutedRef.current) return;
    setPhase("speaking"); await speakAurora(text).catch(() => undefined);
  }, [push]);
  const heard = useCallback(async (text: string) => {
    if (!aliveRef.current || !text.trim()) return;
    push(tookRef.current ? "you" : "them", text.trim());
    if (tookRef.current || mutedRef.current) return;
    busyRef.current = true; setPhase("thinking");
    try {
      const reply = await askAurora(inAppInstruction({ owner, objective: session.objective, name: session.name, persona: settings.assistantPersonaPrompt, contactRule: rule }), asTranscript(linesRef.current, session.name));
      if (aliveRef.current && !tookRef.current && reply) await say(reply.replace(/\s+/g, " ").trim());
    } catch (e) { toast.error((e as Error).message); }
    busyRef.current = false;
    if (aliveRef.current) void hear();
  }, [push, say, hear, owner, session.objective, session.name, settings.assistantPersonaPrompt, rule]);

  useEffect(() => {
    aliveRef.current = true;
    if (!carrier) { void (async () => { busyRef.current = true; await say(openingLine(owner, session.name)); busyRef.current = false; void hear(); })(); }
    return () => { aliveRef.current = false; listenerRef.current?.stop(); stopSpeaking(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- real phone call: follow the server's log ---------- */
  useEffect(() => {
    if (!carrier || !session.logId) return;
    let stop = false;
    const tick = async () => {
      const l = await getLog(session.logId!); if (stop || !l) return;
      linesRef.current = l.transcript ?? []; setLines(linesRef.current);
      const s = l.status;
      if (s === "ended" || l.ended_at) { setPhase("ended"); if (l.summary) setSummary(l.summary); if (!l.summary) setTimeout(() => void tick(), 2500); return; }
      setPhase(s === "ringing" || s === "queued" ? "connecting" : mutedRef.current ? "paused" : "speaking");
      setTimeout(() => void tick(), 2000);
    };
    void tick();
    return () => { stop = true; };
  }, [carrier, session.logId]);

  /* ---------- the three buttons ---------- */
  const mute = async () => {
    const next = !mutedRef.current; mutedRef.current = next; setMuted(next);
    if (next) stopSpeaking();
    if (carrier && session.logId) { try { await controlCarrierCall(session.logId, next ? "mute" : "unmute"); } catch (e) { toast.error((e as Error).message); } }
    else { listenerRef.current?.stop(); void hear(); }
  };
  const takeOver = async () => {
    tookRef.current = true; setTookOver(true); stopSpeaking();
    if (carrier && session.logId) {
      try { await controlCarrierCall(session.logId, "end"); } catch { /* the call may already be over */ }
      if (session.number) window.location.href = `tel:${session.number}`; // a phone call can't be handed over mid-line, so Aurora hangs up and your phone dials them
      toast("Aurora hung up. Your phone is dialling them now.");
    } else { listenerRef.current?.stop(); void hear(); toast("You've taken over. Aurora will stay quiet and keep taking notes."); }
  };
  const end = async () => {
    if (finishing) return; setFinishing(true); aliveRef.current = false; listenerRef.current?.stop(); stopSpeaking(); setPhase("ended");
    if (carrier && session.logId) { try { await controlCarrierCall(session.logId, "end"); } catch { /* already ended */ } return; }
    const text = await summarizeCall(linesRef.current, session.objective, session.name);
    setSummary(text);
    await saveInAppLog(uid, { direction: "outbound", name: session.name, number: "", objective: session.objective, lines: linesRef.current, summary: text, startedAt: startedAt.current });
    setFinishing(false);
  };

  const ended = phase === "ended";
  const bars = Array.from({ length: 17 }, (_, i) => Math.max(0.12, Math.min(1, level * (0.55 + 0.45 * Math.sin(i * 1.3 + secs * 4)) + 0.06)));
  return (
    <div className="space-y-3">
      <div className="lg-dark flex items-center justify-between rounded-2xl px-4 py-3">
        <div><p className="text-sm font-semibold text-foreground">{session.name || "In-app call"}{carrier && session.number ? ` · ${session.number}` : ""}</p>
          <p className="text-[11px] text-muted-foreground">{carrier ? "Phone call" : "Free in-app call"} · {LABEL[tookOver && !ended ? "paused" : phase]}</p></div>
        <span className="font-mono text-lg tabular-nums text-foreground">{fmt(secs)}</span>
      </div>

      {!ended && (
        <div aria-hidden className="flex h-10 items-center justify-center gap-1">
          {bars.map((b, i) => <span key={i} className="w-1 rounded-full bg-violet-300/80 transition-[height] duration-100" style={{ height: `${Math.round(b * 40)}px`, opacity: phase === "listening" || phase === "speaking" ? 1 : 0.35 }} />)}
        </div>
      )}

      <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-2xl bg-white/5 p-3" aria-live="polite">
        {lines.length === 0 && <p className="text-center text-[11px] text-muted-foreground">The conversation will appear here.</p>}
        {lines.map((l, i) => (
          <div key={i} className={`flex ${l.who === "aurora" ? "justify-start" : "justify-end"}`}>
            <span className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-xs ${l.who === "aurora" ? "bg-violet-500/25 text-foreground" : l.who === "you" ? "bg-emerald-500/25 text-foreground" : "bg-white/12 text-foreground"}`}>
              <span className="block text-[9px] uppercase tracking-wide text-muted-foreground">{l.who === "aurora" ? "Aurora" : l.who === "you" ? "You" : session.name || "Them"}</span>{l.text}</span>
          </div>
        ))}
        <div ref={bottom} />
      </div>

      {!ended ? (
        <div className="grid grid-cols-3 gap-2">
          <button onClick={() => void takeOver()} disabled={tookOver} className="flex flex-col items-center gap-1 rounded-2xl bg-emerald-500/25 px-2 py-2.5 text-[11px] text-foreground disabled:opacity-50"><UserRound className="h-4 w-4" />Take over</button>
          <button onClick={() => void mute()} className="flex flex-col items-center gap-1 rounded-2xl bg-white/10 px-2 py-2.5 text-[11px] text-foreground">{muted ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}{muted ? "Unmute Aurora" : "Mute Aurora"}</button>
          <button onClick={() => void end()} className="flex flex-col items-center gap-1 rounded-2xl bg-red-500/35 px-2 py-2.5 text-[11px] text-foreground"><PhoneOff className="h-4 w-4" />End call</button>
        </div>
      ) : (
        <div className="space-y-2 rounded-2xl bg-white/5 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground"><Phone className="h-3.5 w-3.5 text-violet-300" />Call summary</p>
          {summary ? <p className="whitespace-pre-line text-xs text-foreground/90">{summary}</p> : <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Aurora is writing the summary…</p>}
          <button onClick={onClose} className="rounded-full bg-violet-500/30 px-4 py-1.5 text-xs text-foreground">Done</button>
        </div>
      )}
    </div>
  );
};
export default LiveCallScreen;
