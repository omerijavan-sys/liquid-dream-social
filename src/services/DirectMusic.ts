import { supabase } from "@/integrations/supabase/client";

/**
 * Songs Primegram may stream itself, as plain audio. On Android they play in the phone's own player
 * (MusicService.java), so they keep going with the app closed, with controls on the lock screen.
 *   - Audius (audius.co): independent artists. Its Open Music License lets music apps stream these, also in a paid
 *     app, as long as each song names its artist and links back to Audius ("On Audius" in the player).
 *   - Artists: songs people upload to Primegram (music_tracks) and to PIXEL (pixel.songs, shared with PIXEL).
 * The same approach as PIXEL's closed-app music (PIXEL: src/lib/audius.ts, src/lib/songs.ts).
 */
export interface DirectSong {
  id: string; title: string; artist: string; artwork: string | null; kind: "track";
  /** The link that plays the whole song. */
  url: string;
  /** Where the song lives (Audius page), shown as the credit. */
  link?: string;
  source: "audius" | "artists";
}

const API = "https://api.audius.co/v1";
const APP = "Primegram";

type AudiusTrack = {
  id?: string; title?: string; permalink?: string; is_streamable?: boolean; is_stream_gated?: boolean; is_delete?: boolean;
  access?: { stream?: boolean }; artwork?: Record<string, string> | null; user?: { name?: string; handle?: string };
};

export const audiusStream = (id: string) => `${API}/tracks/${encodeURIComponent(id)}/stream?app_name=${APP}`;

export function audiusSong(t: AudiusTrack): DirectSong | null {
  // Songs an artist gated or keeps off streaming never play here.
  if (!t?.id || !t.title || t.is_delete || t.is_streamable === false || t.is_stream_gated || t.access?.stream === false) return null;
  return {
    id: `au_${t.id}`, kind: "track", source: "audius",
    title: t.title.trim(),
    artist: (t.user?.name || t.user?.handle || "Audius artist").trim(),
    artwork: t.artwork?.["480x480"] ?? t.artwork?.["150x150"] ?? null,
    url: audiusStream(t.id),
    link: t.permalink ? `https://audius.co${t.permalink}` : "https://audius.co",
  };
}

/** Trending on Audius this week, or a search (a genre name works too). */
export async function audiusSongs(q?: string | null): Promise<DirectSong[]> {
  const term = (q ?? "").trim().slice(0, 100);
  const params = new URLSearchParams(term ? { query: term, limit: "40", app_name: APP } : { time: "week", limit: "50", app_name: APP });
  const res = await fetch(`${API}/tracks/${term ? "search" : "trending"}?${params}`);
  if (!res.ok) throw new Error(`Audius isn't answering right now (${res.status}).`);
  const json = (await res.json()) as { data?: AudiusTrack[] };
  const seen = new Set<string>();
  return (json.data ?? []).map(audiusSong).filter((s): s is DirectSong => !!s && !seen.has(s.id) && !!seen.add(s.id));
}

type Row = { id: string; title: string; artist: string | null; audio_url: string; cover_url: string | null };
const clean = (q: string) => q.trim().replace(/[%,()*]/g, " ").slice(0, 80);

/** Songs Primegram and PIXEL artists uploaded themselves, newest first (or matching a search). */
export async function artistSongs(q?: string | null): Promise<DirectSong[]> {
  const term = q ? clean(q) : "";
  let prime = supabase.from("music_tracks" as never).select("id,title,artist,audio_url,cover_url").order("created_at", { ascending: false }).limit(40);
  if (term) prime = prime.or(`title.ilike.%${term}%,artist.ilike.%${term}%`);
  // pixel.songs only shows songs whose artist's profile the viewer may see (its own rules).
  let pixel = supabase.schema("pixel" as never).from("songs" as never).select("id,title,artist,audio_url,cover_url").order("created_at", { ascending: false }).limit(40);
  if (term) pixel = pixel.or(`title.ilike.%${term}%,artist.ilike.%${term}%`);
  const [a, b] = await Promise.all([prime, pixel].map(p => Promise.resolve(p).then(r => (r.error ? [] : ((r.data ?? []) as unknown as Row[]))).catch(() => [] as Row[])));
  const out = (rows: Row[], tag: string, fallback: string): DirectSong[] => rows
    .filter(r => r.audio_url?.startsWith("https://"))
    .map(r => ({ id: `${tag}_${r.id}`, kind: "track", source: "artists", title: r.title, artist: r.artist || fallback, artwork: r.cover_url, url: r.audio_url }));
  return [...out(a, "up", "Primegram artist"), ...out(b, "px", "PIXEL artist")];
}
