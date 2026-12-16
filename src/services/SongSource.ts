import { findFullStream } from "./FullTrack";
import { playSong, playUrl, playYouTube } from "./MusicEngine";

/**
 * Where a post's song plays from, saved with the post when the song is picked:
 *   - a direct audio link (https://…): can be locked into the picture and starts instantly;
 *   - "yt:<video id>": the song only exists on YouTube, so it plays from that exact video (no searching later).
 * Saving it at pick time is what makes a song start on time instead of loading after the post or story is over.
 */
export const YT = "yt:";
export const isYtSource = (src?: string | null) => !!src && src.startsWith(YT);
export const isDirectSource = (src?: string | null) => !!src && /^https?:\/\//i.test(src);

const resolved = new Map<string, string | null>();
const clean = (v: string) => v.replace(/\(.*?\)|\[.*?\]|feat\.?.*/gi, "").trim();

/** Finds a source for a picked song: its own link, a full free stream, else the YouTube video. Null when none. */
export async function resolveSongSource(t: { title: string; artist: string; streamUrl?: string | null }): Promise<string | null> {
  if (isDirectSource(t.streamUrl) || isYtSource(t.streamUrl)) return t.streamUrl!;
  const key = `${t.title}|${t.artist}`;
  if (resolved.has(key)) return resolved.get(key)!;
  let out: string | null = await findFullStream(t.title, t.artist).catch(() => null);
  if (!out) {
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data } = await supabase.functions.invoke("yt-find", { body: { q: `${clean(t.title)} ${clean(t.artist.split(",")[0])} official audio` } });
      if (typeof data?.id === "string" && /^[\w-]{11}$/.test(data.id)) out = YT + data.id;
    } catch { /* none found */ }
  }
  resolved.set(key, out);
  return out;
}

/** Plays a song from its saved source, starting at the chosen second. Falls back to a search for old posts with no source. */
export async function playSongSource(t: { key: string; title: string; artist: string; artwork?: string | null; src?: string | null; start?: number }) {
  const start = t.start && t.start > 0 ? t.start : undefined;
  if (isYtSource(t.src)) return playYouTube({ key: t.key, title: t.title, artist: t.artist, artwork: t.artwork, yt: t.src!.slice(YT.length), start });
  if (isDirectSource(t.src)) return playUrl({ key: t.key, title: t.title, artist: t.artist, artwork: t.artwork, url: t.src!, start });
  await playSong(t.title, t.artist, t.artwork, t.key, start);
}
