import { Capacitor } from "@capacitor/core";

/**
 * "Talk to interrupt". While Aurora speaks, watch the microphone for the person talking over her and call onVoice once.
 * Android app: a native detector with the phone's echo canceller (so her own voice never triggers it).
 * Web: a small loudness detector on a mic stream with the browser's echo cancellation switched on.
 */
export async function watchForBargeIn(onVoice: () => void): Promise<() => void> {
  let stopped = false;
  const fire = () => { if (!stopped) { stopped = true; onVoice(); } };
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
    try {
      const { AuroraDevice } = await import("@/services/AuroraDevice");
      const h = await AuroraDevice.addListener("auroraBarge", fire);
      await AuroraDevice.bargeStart();
      return () => { stopped = true; void h.remove(); void AuroraDevice.bargeStop().catch(() => undefined); };
    } catch { return () => { stopped = true; }; }
  }
  if (!navigator.mediaDevices?.getUserMedia) return () => undefined;
  let stream: MediaStream | null = null, ctx: AudioContext | null = null, timer = 0;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (stopped) { stream.getTracks().forEach((t) => t.stop()); return () => undefined; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC(); const an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize); const t0 = Date.now(); let noise = 0.01, loud = 0;
    timer = window.setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let s = 0; for (const v of buf) s += v * v; const rms = Math.sqrt(s / buf.length);
      if (Date.now() - t0 < 500) { noise = Math.max(noise, rms); return; }
      if (rms > Math.max(0.05, noise * 3.2)) loud++; else { loud = Math.max(0, loud - 1); noise = noise * 0.97 + rms * 0.03; }
      if (loud >= 5) fire();
    }, 40);
  } catch { /* no mic: no barge-in */ }
  return () => { stopped = true; clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); void ctx?.close().catch(() => undefined); };
}

/** Once, ask Android to let Aurora run in the background (so the system doesn't reset the default assistant). */
export async function askBatteryOnce() {
  if (!(Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android")) return;
  try {
    if (localStorage.getItem("aurora_battery_asked") === "1") return;
    const { AuroraDevice } = await import("@/services/AuroraDevice");
    const s = await AuroraDevice.batteryStatus();
    localStorage.setItem("aurora_battery_asked", "1");
    if (!s.unrestricted) await AuroraDevice.batteryRequest();
  } catch { /* older app */ }
}
