let ctx: AudioContext | null = null;
/** A short, soft, futuristic two-note chime made with Web Audio, so there is no file to load and no delay. */
export function wakeChime(): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx ?? new AC();
    if (ctx.state === "suspended") void ctx.resume();
    const c = ctx, t = c.currentTime;
    [[660, 0], [990, 0.09], [1320, 0.18]].forEach(([f, d]) => {
      const o = c.createOscillator(); o.type = "sine"; o.frequency.value = f;
      const o2 = c.createOscillator(); o2.type = "triangle"; o2.frequency.value = f * 2;
      const g = c.createGain(); const at = t + d;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.16, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.34);
      o.connect(g); o2.connect(g); g.connect(c.destination);
      o.start(at); o2.start(at); o.stop(at + 0.36); o2.stop(at + 0.36);
    });
  } catch { /* the chime is a bonus */ }
}

/** A tiny glass "got it" ping the moment your voice ends, so there is never dead silence while she thinks. */
export function thinkChime(): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx ?? new AC();
    if (ctx.state === "suspended") void ctx.resume();
    const c = ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(1568, t); o.frequency.exponentialRampToValueAtTime(1175, t + 0.18);
    const o2 = c.createOscillator(); o2.type = "triangle"; o2.frequency.value = 3136;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g); o2.connect(g); g.connect(c.destination); o.start(t); o2.start(t); o.stop(t + 0.3); o2.stop(t + 0.3);
  } catch { /* a bonus */ }
}
