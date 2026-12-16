import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { ChevronRight, Link2, Loader2, Lock, Music2, Search, Star, Sticker, Trash2, Type, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePremium } from "@/lib/premium";
import { searchGlobalMusic, type GlobalMusicTrack } from "@/services/GlobalMusicService";
import { getMusicState, seekMusic, stopMusic, useMusic } from "@/services/MusicEngine";
import { playSongSource, resolveSongSource } from "@/services/SongSource";
import { DEFAULT_MUSIC_STICKER, DraggableMusicSticker, cleanMusicSticker, fetchLyrics, linesForClip, type LyricLine, type MusicStickerData } from "@/features/stories/MusicSticker";
import MusicClipPicker from "@/components/MusicClipPicker";
import { StickerComposer, cleanSticker, type StorySticker } from "@/features/stories/StorySticker";
import { DraggableStoryText, MAX_TEXTS, TEXT_COLORS, cleanStoryTexts, type StoryText } from "@/features/stories/StoryText";

export type StoryDraft = {
  file: File;
  track: GlobalMusicTrack | null;
  /** The part of the song that plays, in seconds. */
  clip: { start: number; len: number };
  closeFriends: boolean;
  link: string | null;
  sticker: StorySticker | null;
  /** Where the song sticker sits and how it looks (card, lyrics or hidden). */
  musicSticker: MusicStickerData | null;
  /** Text typed on the story. */
  texts: StoryText[] | null;
};

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

type Panel = "music" | "trim" | "sticker" | "link" | "text" | null;

/**
 * Instagram-style story editor: opens after a photo or video is picked, shows it full screen with
 * the story tools (music, sticker, link) down the side, and shares to Your story or Close friends.
 */
const StoryComposer = ({ file, initialSticker, onShare, onClose }: { file: File; initialSticker?: StorySticker | null; onShare: (d: StoryDraft) => void; onClose: () => void }) => {
  const navigate = useNavigate();
  const { level: premiumLevel } = usePremium();
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const isVideo = file.type.startsWith("video/");

  const [panel, setPanel] = useState<Panel>(initialSticker ? "sticker" : null);
  const [track, setTrack] = useState<GlobalMusicTrack | null>(null);
  const [clip, setClip] = useState({ start: 0, len: 15 });
  const [sticker, setSticker] = useState<StorySticker | null>(initialSticker ?? null);
  const [link, setLink] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalMusicTrack[]>([]);
  const [searching, setSearching] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const [musicSticker, setMusicSticker] = useState<MusicStickerData>(DEFAULT_MUSIC_STICKER);
  const [lyrics, setLyrics] = useState<LyricLine[] | null>(null);
  const lyricsFor = useRef("");
  const [texts, setTexts] = useState<StoryText[]>([]);
  const [editing, setEditing] = useState(-1);
  const editText = (patch: Partial<StoryText>) => setTexts((all) => all.map((t, i) => (i === editing ? { ...t, ...patch } : t)));
  const addText = () => {
    if (texts.length >= MAX_TEXTS) { toast.error(`Up to ${MAX_TEXTS} texts on a story`); return; }
    setTexts((all) => [...all, { text: "", x: 0.5, y: 0.25 + all.length * 0.1, color: "#ffffff", bg: false, size: "m" }]);
    setEditing(texts.length); setPanel("text");
  };
  // Closing the text panel drops a text left empty.
  const closeText = () => { setTexts((all) => all.filter((t) => t.text.trim())); setEditing(-1); setPanel(null); };

  // Hear the chosen part of the song looping while editing, like Instagram (the trim sheet runs its own preview).
  const m = useMusic();
  const loopKey = track ? `clip|story|${track.id}` : "";
  const looping = !!track?.streamUrl && panel !== "trim";
  useEffect(() => {
    if (!looping || !track?.streamUrl) return;
    void (async () => {
      await playSongSource({ key: loopKey, title: track.title, artist: track.artist, artwork: track.artwork, src: track.streamUrl, start: clip.start }).catch(() => undefined);
    })();
    return () => { if (getMusicState().track?.key === loopKey) stopMusic(); };
  }, [looping, loopKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (looping && m.track?.key === loopKey && !m.paused && (m.pos >= clip.start + clip.len || m.pos < clip.start - 1)) seekMusic(clip.start);
  }, [m.pos, m.paused, m.track?.key, looping, loopKey, clip.start, clip.len]);
  useEffect(() => () => stopMusic(), []);
  // Suggest something to start with, so the music tab is never empty.
  useEffect(() => {
    if (panel !== "music" || results.length) return;
    void searchGlobalMusic("trending", 8).then(setResults).catch(() => undefined);
  }, [panel]); // eslint-disable-line react-hooks/exhaustive-deps

  const search = async () => {
    const q = query.trim();
    if (q.length < 2) { toast.error("Enter at least two letters to search for a song."); return; }
    setSearching(true);
    try { setResults(await searchGlobalMusic(q, 8)); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Music search is unavailable."); }
    finally { setSearching(false); }
  };

  // A song is only taken once we know where it plays from, so it starts on time in the story (and can be locked in).
  const pickSong = async (t: GlobalMusicTrack) => {
    setPicking(t.id);
    try {
      const src = await resolveSongSource(t);
      if (!src) { toast.error("This song can't be played right now. Try another one."); return; }
      setTrack({ ...t, streamUrl: src }); setClip({ start: 0, len: 15 }); setLyrics(null); lyricsFor.current = "";
      setMusicSticker((d) => ({ ...d, style: d.style === "lyrics" ? "card" : d.style }));
      setPanel("trim");
    } finally { setPicking(null); }
  };

  // Tapping the sticker (or a look button) switches between the song card, its lyrics and no sticker.
  const setLook = async (style: MusicStickerData["style"]) => {
    if (style === "lyrics" && track) {
      const key = `${track.title}|${track.artist}`;
      if (lyricsFor.current !== key) {
        toast.loading("Finding the lyrics…", { id: "lyrics" });
        const found = await fetchLyrics(track.title, track.artist);
        toast.dismiss("lyrics");
        lyricsFor.current = key; setLyrics(found);
        if (!found) { toast.error("No timed lyrics found for this song"); return; }
      } else if (!lyrics) { toast.error("No timed lyrics found for this song"); return; }
    }
    setMusicSticker((d) => ({ ...d, style }));
  };
  const nextLook = () => void setLook(musicSticker.style === "card" ? "lyrics" : musicSticker.style === "lyrics" ? "hidden" : "card");
  const clipLines = useMemo(() => (lyrics ? linesForClip(lyrics, clip.start, clip.len) : undefined), [lyrics, clip.start, clip.len]);
  const clipPos = m.track?.key === loopKey ? Math.max(0, m.pos - clip.start) : 0;

  const share = (closeFriends: boolean) => {
    const checked = cleanSticker(sticker);
    if (checked.error) { toast.error(checked.error); setPanel("sticker"); return; }
    const l = link.trim();
    const okLink = premiumLevel >= 2 && /^https:\/\/\S{3,}$/.test(l) && l.length <= 300 ? l : null;
    if (l && !okLink) { toast.error("Links need to start with https://"); setPanel("link"); return; }
    stopMusic();
    const ms = track ? cleanMusicSticker({ ...musicSticker, lyrics: musicSticker.style === "lyrics" ? clipLines : undefined }) : null;
    onShare({ file, track, clip, closeFriends, link: okLink, sticker: checked.sticker ?? null, musicSticker: ms, texts: cleanStoryTexts(texts) });
  };

  const tool = (id: Exclude<Panel, null>, label: string, icon: JSX.Element, on: boolean, locked = false) => (
    <button type="button" aria-label={label} aria-pressed={panel === id}
      onClick={() => (locked ? navigate("/extreme?tab=verified") : setPanel((p) => (p === id ? null : id)))}
      className="flex items-center gap-2 self-end">
      <span className="rounded-full bg-black/40 px-2 py-0.5 text-[11px] font-semibold text-white opacity-90">{label}</span>
      <span className={`flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-md ${on ? "bg-white text-black" : "bg-black/45 text-white"}`}>{locked ? <Lock className="h-4 w-4" /> : icon}</span>
    </button>
  );

  return createPortal(
    <div data-keep-playing role="dialog" aria-modal="true" aria-label="New story" className="fixed inset-0 z-[101] flex flex-col bg-black text-white">
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {isVideo
          ? <video src={url} autoPlay loop playsInline muted={!!track} className="absolute inset-0 h-full w-full object-cover" />
          : <img src={url} alt="Your story" className="absolute inset-0 h-full w-full object-cover" />}

        <div className="absolute inset-x-0 top-0 flex items-start justify-between p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button type="button" onClick={() => { stopMusic(); onClose(); }} aria-label="Discard story" className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 backdrop-blur-md"><X className="h-5 w-5" /></button>
          <div className="flex flex-col gap-3">
            {tool(track ? "trim" : "music", track ? "Music ✓" : "Music", <Music2 className="h-5 w-5" />, !!track)}
            <button type="button" aria-label="Text" onClick={addText} className="flex items-center gap-2 self-end">
              <span className="rounded-full bg-black/40 px-2 py-0.5 text-[11px] font-semibold text-white opacity-90">{texts.length ? `Text (${texts.length})` : "Text"}</span>
              <span className={`flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-md ${panel === "text" ? "bg-white text-black" : "bg-black/45 text-white"}`}><Type className="h-5 w-5" /></span>
            </button>
            {tool("sticker", sticker ? "Sticker ✓" : "Sticker", <Sticker className="h-5 w-5" />, !!sticker)}
            {tool("link", link ? "Link ✓" : "Link", <Link2 className="h-5 w-5" />, !!link, premiumLevel < 2)}
          </div>
        </div>

        {track && (
          <DraggableMusicSticker data={{ ...musicSticker, lyrics: clipLines }} song={{ title: track.title, artist: `${track.artist} · ${fmt(clip.start)}–${fmt(clip.start + clip.len)}`, art: track.artwork }}
            pos={clipPos} onMove={(x, y) => setMusicSticker((d) => ({ ...d, x, y }))} onTap={nextLook} />
        )}
        {texts.map((t, i) => (i === editing && !t.text ? null : (
          <DraggableStoryText key={i} t={t} onMove={(x, y) => setTexts((all) => all.map((u, k) => (k === i ? { ...u, x, y } : u)))} onTap={() => { setEditing(i); setPanel("text"); }} />
        )))}

        {panel && (
          <div className="absolute inset-x-0 bottom-0 max-h-[60%] overflow-y-auto rounded-t-3xl bg-card p-4 text-foreground shadow-2xl">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-muted" />
            {panel === "music" && (
              <>
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
                  <label className="sr-only" htmlFor="story-music-search">Search songs</label>
                  <input id="story-music-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search songs or artists" className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary" />
                  <Button type="submit" size="icon" aria-label="Search music" disabled={searching}><Search /></Button>
                </form>
                {searching && <p role="status" className="mt-3 text-xs text-muted-foreground">Searching music…</p>}
                <div className="mt-2 flex flex-col gap-1">
                  {results.map((t) => (
                    <button key={t.id} type="button" onClick={() => void pickSong(t)} disabled={!!picking} className="flex items-center gap-3 rounded-xl p-2 text-left hover:bg-muted disabled:opacity-60">
                      {t.artwork ? <img src={t.artwork} alt="" className="size-9 rounded-lg object-cover" /> : <Music2 className="size-5 text-primary" />}
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{t.title}</span><span className="block truncate text-xs text-muted-foreground">{t.artist}</span></span>
                      {picking === t.id && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                    </button>
                  ))}
                </div>
              </>
            )}
            {panel === "trim" && track && (
              <>
                <p className="text-sm font-semibold">Choose the part that plays</p>
                <p className="text-xs text-muted-foreground">Slide to pick the part, and the length buttons set how long it plays.</p>
                <p className="truncate text-xs text-muted-foreground">{track.title} · {track.artist}</p>
                <MusicClipPicker track={{ title: track.title, artist: track.artist, artUrl: track.artwork, streamUrl: track.streamUrl }} start={clip.start} len={clip.len} onChange={(start, len) => setClip({ start, len })} slide />
                <p className="mt-3 text-xs font-semibold">Sticker</p>
                <div className="mt-1 flex gap-2" role="group" aria-label="Song sticker look">
                  {([["card", "Song card"], ["lyrics", "Lyrics"], ["hidden", "No sticker"]] as const).map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={musicSticker.style === id} onClick={() => void setLook(id)}
                      className={`flex-1 rounded-full px-3 py-1.5 text-xs font-semibold ${musicSticker.style === id ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{label}</button>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">Drag the sticker on your story to move it. Tap it to switch the look.</p>
                <div className="mt-3 flex gap-2">
                  <Button type="button" variant="ghost" onClick={() => { stopMusic(); setTrack(null); setPanel(null); }}>Remove</Button>
                  <Button type="button" variant="secondary" className="flex-1" onClick={() => setPanel("music")}>Change song</Button>
                  <Button type="button" className="flex-1" onClick={() => setPanel(null)}>Done</Button>
                </div>
              </>
            )}
            {panel === "sticker" && <StickerComposer value={sticker} onChange={setSticker} />}
            {panel === "text" && texts[editing] && (
              <div className="space-y-3">
                <textarea autoFocus value={texts[editing].text} onChange={(e) => editText({ text: e.target.value.slice(0, 120) })} rows={2} placeholder="Type something…" aria-label="Story text"
                  className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus:ring-2 focus:ring-primary" />
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Text colour">
                  {TEXT_COLORS.map((c) => (
                    <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={texts[editing].color === c} onClick={() => editText({ color: c })}
                      className={`h-8 w-8 rounded-full border-2 ${texts[editing].color === c ? "border-primary ring-2 ring-primary/40" : "border-border"}`} style={{ background: c }} />
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" aria-pressed={texts[editing].bg} onClick={() => editText({ bg: !texts[editing].bg })} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${texts[editing].bg ? "bg-primary text-primary-foreground" : "bg-muted"}`}>Highlight</button>
                  {([["s", "Small"], ["m", "Medium"], ["l", "Large"]] as const).map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={texts[editing].size === id} onClick={() => editText({ size: id })} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${texts[editing].size === id ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{label}</button>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">Drag the text on your story to move it. Tap it to edit.</p>
                <div className="flex gap-2">
                  <Button type="button" variant="ghost" onClick={() => { setTexts((all) => all.filter((_, i) => i !== editing)); setEditing(-1); setPanel(null); }}><Trash2 className="mr-1 h-4 w-4" />Delete</Button>
                  <Button type="button" className="flex-1" onClick={closeText}>Done</Button>
                </div>
              </div>
            )}
            {panel === "link" && (
              <div className="flex gap-2">
                <input autoFocus value={link} onChange={(e) => setLink(e.target.value.slice(0, 300))} placeholder="https://your-link" inputMode="url" aria-label="Story link"
                  className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary" />
                <Button type="button" onClick={() => setPanel(null)}>Done</Button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button type="button" onClick={() => share(false)} className="flex flex-1 items-center justify-center gap-2 rounded-full bg-white/15 py-3 text-sm font-semibold">
          Your story
        </button>
        <button type="button" onClick={() => share(true)} className="flex flex-1 items-center justify-center gap-2 rounded-full bg-green-600 py-3 text-sm font-semibold">
          <Star className="h-4 w-4 fill-white" />Close friends
        </button>
        <button type="button" onClick={() => share(false)} aria-label="Share story" className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black"><ChevronRight className="h-5 w-5" /></button>
      </div>
    </div>,
    document.body,
  );
};

export default StoryComposer;
