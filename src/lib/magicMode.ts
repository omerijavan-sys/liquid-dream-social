import { useSyncExternalStore } from "react";

/** Magic mode: Aurora goes gloriously silly. Confident nonsense, ridiculous questions and a duck quack before she speaks. */
const KEY = "aurora_magic";
const subs = new Set<() => void>();
export const magicOn = (): boolean => { try { return localStorage.getItem(KEY) === "on"; } catch { return false; } };
export const setMagic = (on: boolean) => { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* ignore */ } subs.forEach((f) => f()); };
export const useMagic = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, magicOn, () => false);

/** Sent to the AI as an extra system message while magic mode is on. */
export const SILLY_PROMPT =
  "MAGIC MODE is ON. Be gloriously silly: answer with confident, absurd, made-up nonsense in a deadpan, very short way (one or two sentences), the kind of line people would screenshot and share. " +
  "Very often end with one ridiculous question back to the user (like 'Would you rather fight one horse-sized duck or a hundred duck-sized horses?'). " +
  "The app plays a quack sound for you, so do not write 'quack' every time. " +
  "Never present the nonsense as real advice on health, money, safety, the law or news: if the user asks something serious, or asks you to do something in the app, do it properly first (any action tag stays first), then add one silly line. " +
  "Keep it kind and clean: no jokes about anyone's tribe, religion, looks, illness or tragedy, and never invent facts about real people.";

export const SILLY_OPENERS = [
  "If a pigeon opened a bank, would my money be paid in crumbs?",
  "Quick question: do fish get wet, or are they just professionally damp?",
  "Would you rather fight one horse-sized duck, or a hundred duck-sized horses?",
  "If I put a hat on a hat, is it a hat-trick or a crime?",
  "Be honest: is cereal a soup that has given up?",
  "How many clouds does it take to change a lightbulb? I have a theory, and it is mostly pudding.",
  "If a banana sneezed in a library, who would be more embarrassed, the banana or the library?",
  "Do you think spiders have group chats, and am I in the muted one?",
];
export const sillyOpener = () => SILLY_OPENERS[Math.floor(Math.random() * SILLY_OPENERS.length)];

let ctx: AudioContext | null = null;
let lastQuack = 0;
/** A synthesized duck quack (two nasal, falling-pitch bursts). No audio file needed. */
export function quack(): void {
  if (Date.now() - lastQuack < 1800) return; // once per reply, not once per sentence
  lastQuack = Date.now();
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx ?? new AC();
    if (ctx.state === "suspended") void ctx.resume();
    const c = ctx, t0 = c.currentTime;
    const burst = (at: number, base: number, len: number) => {
      const osc = c.createOscillator(); osc.type = "sawtooth";
      osc.frequency.setValueAtTime(base * 1.5, at);
      osc.frequency.exponentialRampToValueAtTime(base * 0.62, at + len);
      const f1 = c.createBiquadFilter(); f1.type = "bandpass"; f1.frequency.value = 1150; f1.Q.value = 5;
      const f2 = c.createBiquadFilter(); f2.type = "peaking"; f2.frequency.value = 2400; f2.gain.value = 9;
      const am = c.createGain(); am.gain.value = 0.6;
      const lfo = c.createOscillator(); lfo.frequency.value = 62; const depth = c.createGain(); depth.gain.value = 0.4; lfo.connect(depth).connect(am.gain);
      const env = c.createGain();
      env.gain.setValueAtTime(0.0001, at);
      env.gain.exponentialRampToValueAtTime(0.7, at + 0.015);
      env.gain.setValueAtTime(0.6, at + len * 0.7);
      env.gain.exponentialRampToValueAtTime(0.0001, at + len);
      osc.connect(f1).connect(f2).connect(am).connect(env).connect(c.destination);
      osc.start(at); lfo.start(at); osc.stop(at + len + 0.02); lfo.stop(at + len + 0.02);
    };
    burst(t0, 330, 0.17);
    burst(t0 + 0.22, 300, 0.2);
  } catch { /* sound is a bonus */ }
}

/** Share Aurora's silliest line (native share sheet, else copy). */
export async function shareSilly(line: string): Promise<"shared" | "copied" | "failed"> {
  const text = `🦆 Aurora just said: “${line.trim().slice(0, 240)}”\nTry Magic Mode on Primegram`;
  const url = "https://primegramx.co.ke";
  try {
    if (navigator.share) { await navigator.share({ text, url }); return "shared"; }
    await navigator.clipboard.writeText(`${text} ${url}`); return "copied";
  } catch { return "failed"; }
}
