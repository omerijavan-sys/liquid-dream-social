import { useRef } from "react";
import { Music2 } from "lucide-react";

/**
 * The song on a story, like Instagram: a card or the song's lyrics, placed anywhere on the story by dragging.
 * x and y are the sticker's centre as a fraction of the story (0–1). Lyrics are the timed lines of the chosen
 * part of the song, with t in seconds from the start of that part.
 */
export type LyricLine = { t: number; l: string };
export type MusicStickerData = { x: number; y: number; style: "card" | "lyrics" | "hidden"; lyrics?: LyricLine[] };
export const STYLES: MusicStickerData["style"][] = ["card", "lyrics", "hidden"];
export const DEFAULT_MUSIC_STICKER: MusicStickerData = { x: 0.5, y: 0.38, style: "card" };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0.5));

/** Keeps only what can be saved: a sensible position, a known look and at most 40 short lines. */
export const cleanMusicSticker = (d: MusicStickerData | null | undefined): MusicStickerData | null => {
  if (!d || !STYLES.includes(d.style)) return null;
  const lyrics = d.style === "lyrics" && Array.isArray(d.lyrics)
    ? d.lyrics.filter((x) => Number.isFinite(x.t) && typeof x.l === "string" && x.l.trim()).slice(0, 40).map((x) => ({ t: Math.max(0, Math.round(x.t * 10) / 10), l: x.l.trim().slice(0, 100) }))
    : undefined;
  return { x: clamp(d.x, 0.08, 0.92), y: clamp(d.y, 0.08, 0.92), style: d.style, ...(lyrics?.length ? { lyrics } : {}) };
};

/** Reads "[mm:ss.xx] words" lines (LRC) into seconds and text. */
export const parseLrc = (lrc: string): LyricLine[] => {
  const out: LyricLine[] = [];
  for (const row of lrc.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\]/g)];
    const text = row.replace(/\[[^\]]*\]/g, "").trim();
    for (const s of stamps) out.push({ t: Number(s[1]) * 60 + Number(s[2]), l: text });
  }
  return out.sort((a, b) => a.t - b.t);
};

/** The lines sung during the chosen part of the song, timed from the start of that part. */
export const linesForClip = (lines: LyricLine[], start: number, len: number): LyricLine[] => {
  const end = start + len;
  const before = [...lines].reverse().find((x) => x.t <= start && x.l);
  const inside = lines.filter((x) => x.t > start && x.t < end);
  return [...(before ? [{ t: 0, l: before.l }] : []), ...inside.map((x) => ({ t: x.t - start, l: x.l }))].filter((x) => x.l);
};

const lyricCache = new Map<string, LyricLine[] | null>();
/** Timed lyrics from LRCLIB (a free, open lyrics library). Null when the song has none. */
export async function fetchLyrics(title: string, artist: string): Promise<LyricLine[] | null> {
  const key = `${title}|${artist}`.toLowerCase();
  if (lyricCache.has(key)) return lyricCache.get(key)!;
  const clean = (v: string) => v.replace(/\(.*?\)|\[.*?\]|feat\.?.*/gi, "").trim();
  let out: LyricLine[] | null = null;
  try {
    const u = new URL("https://lrclib.net/api/search");
    u.searchParams.set("track_name", clean(title));
    u.searchParams.set("artist_name", clean(artist.split(",")[0]));
    const r = await fetch(u);
    if (r.ok) {
      const list = (await r.json()) as Array<{ syncedLyrics?: string | null }>;
      const hit = list.find((x) => x.syncedLyrics);
      if (hit?.syncedLyrics) out = parseLrc(hit.syncedLyrics);
    }
  } catch { out = null; }
  lyricCache.set(key, out?.length ? out : null);
  return lyricCache.get(key)!;
}

/** The line being sung `pos` seconds into the chosen part, and the next one. */
export const currentLine = (lines: LyricLine[] | undefined, pos: number) => {
  if (!lines?.length) return { now: "", next: "" };
  let i = -1;
  for (let k = 0; k < lines.length; k++) if (lines[k].t <= pos) i = k;
  return { now: lines[Math.max(0, i)]?.l ?? "", next: lines[i + 1]?.l ?? "" };
};

type Song = { title: string; artist?: string | null; art?: string | null };

/** How the sticker looks (used in the editor and in the story viewer). */
export const MusicStickerFace = ({ data, song, pos }: { data: MusicStickerData; song: Song; pos: number }) => {
  if (data.style === "lyrics" && data.lyrics?.length) {
    const { now, next } = currentLine(data.lyrics, pos);
    return (
      <div className="flex max-w-[78vw] flex-col items-center gap-1 text-center [text-shadow:0_2px_10px_rgba(0,0,0,0.65)]">
        <p key={now} className="animate-in fade-in slide-in-from-bottom-1 text-2xl font-extrabold leading-tight text-white">{now || "♪"}</p>
        {next && <p className="text-base font-semibold text-white/55">{next}</p>}
        <span className="mt-1 flex items-center gap-1 rounded-full bg-black/35 px-2 py-0.5 text-[11px] font-semibold text-white/85"><Music2 className="h-3 w-3" />{song.title}</span>
      </div>
    );
  }
  return (
    <div className="flex max-w-[78vw] items-center gap-2 rounded-2xl bg-white/90 px-3 py-2 text-black shadow-lg">
      {song.art ? <img src={song.art} alt="" className="h-9 w-9 rounded-lg object-cover" /> : <Music2 className="h-5 w-5" />}
      <span className="min-w-0 text-left"><span className="block truncate text-sm font-semibold">{song.title}</span>{song.artist && <span className="block truncate text-xs opacity-70">{song.artist}</span>}</span>
    </div>
  );
};

/** In the story viewer: the sticker where the poster placed it. */
export const MusicStickerView = ({ data, song, pos }: { data: MusicStickerData; song: Song; pos: number }) =>
  data.style === "hidden" ? null : (
    <div className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2" style={{ left: `${data.x * 100}%`, top: `${data.y * 100}%` }}>
      <MusicStickerFace data={data} song={song} pos={pos} />
    </div>
  );

/** In the story editor: drag the sticker anywhere; a tap (without dragging) calls onTap. */
export const DraggableMusicSticker = ({ data, song, pos, onMove, onTap }: { data: MusicStickerData; song: Song; pos: number; onMove: (x: number, y: number) => void; onTap: () => void }) => {
  const drag = useRef<{ id: number; moved: boolean; sx: number; sy: number } | null>(null);
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current; if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    d.moved = true;
    const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    onMove(clamp((e.clientX - box.left) / box.width, 0.08, 0.92), clamp((e.clientY - box.top) / box.height, 0.08, 0.92));
  };
  return (
    <div role="button" tabIndex={0} aria-label={`Song sticker: drag to move, tap to change the look (now ${data.style})`}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTap(); } }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, moved: false, sx: e.clientX, sy: e.clientY }; }}
      onPointerMove={move}
      onPointerUp={() => { const d = drag.current; drag.current = null; if (d && !d.moved) onTap(); }}
      onPointerCancel={() => { drag.current = null; }}
      className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none select-none ${data.style === "hidden" ? "opacity-40" : ""}`}
      style={{ left: `${data.x * 100}%`, top: `${data.y * 100}%` }}>
      {data.style === "hidden"
        ? <span className="flex items-center gap-1 rounded-full bg-black/50 px-3 py-1.5 text-xs font-semibold text-white"><Music2 className="h-3.5 w-3.5" />Song only (sticker hidden)</span>
        : <MusicStickerFace data={data} song={song} pos={pos} />}
    </div>
  );
};
