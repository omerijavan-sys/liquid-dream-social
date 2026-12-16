const AUDIO_MIMES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];

/** The best narration format this device can record, or undefined to let the browser choose. */
export const pickAudioMime = (): string | undefined =>
  typeof MediaRecorder === "undefined" ? undefined : AUDIO_MIMES.find(m => MediaRecorder.isTypeSupported(m));

/** A volume slider value (0..100) as a 0..1 gain, never outside the range. */
export const toGain = (percent: number): number => (Number.isFinite(percent) ? Math.max(0, Math.min(1, percent / 100)) : 1);

/** Default level for the video's own sound under a voiceover: quiet enough to talk over. */
export const DEFAULT_ORIGINAL_PERCENT = 35;

export type Voiceover = { blob: Blob; videoVol: number };

/** The mix passed to the baker: your voice at full level, the original sound at the chosen level, played once. */
export const voiceMix = (v: Voiceover, url: string) => ({ url, start: 0, len: 3, musicVol: 1, videoVol: v.videoVol, once: true });
