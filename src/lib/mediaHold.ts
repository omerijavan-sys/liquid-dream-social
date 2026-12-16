import { getMusicState, subscribeMusic } from "@/services/MusicEngine";
/**
 * Feed videos pause while something else owns the screen or the speakers: a story, the story editor, or music you started.
 * Anything that takes over calls holdFeedMedia() and calls the returned function when it closes; feed videos resume then.
 * Videos inside an element marked data-keep-playing (the story viewer itself) are left alone.
 */
let holds = 0;
const RESUME = "prime:feed-media-resume";

const pauseOthers = () => {
  document.querySelectorAll("video").forEach((v) => {
    if (!v.paused && !v.closest("[data-keep-playing]")) v.pause();
  });
};

export const feedMediaHeld = () => holds > 0;

export function holdFeedMedia(): () => void {
  holds++;
  pauseOthers();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds = Math.max(0, holds - 1);
    if (!holds) window.dispatchEvent(new Event(RESUME));
  };
}

/** Feed players call this to restart themselves (if still on screen) once nothing holds the screen. */
export const onFeedMediaResume = (f: () => void) => {
  window.addEventListener(RESUME, f);
  return () => window.removeEventListener(RESUME, f);
};

// Music you play (not a post's own song) pauses the feed's videos until it stops.
let musicRelease: (() => void) | null = null;
if (typeof window !== "undefined") {
  subscribeMusic(() => {
    const s = getMusicState();
    const playing = !!s.track && !s.paused && !s.track.key.startsWith("post|");
    if (playing && !musicRelease) musicRelease = holdFeedMedia();
    else if (!playing && musicRelease) { const r = musicRelease; musicRelease = null; r(); }
  });
}
