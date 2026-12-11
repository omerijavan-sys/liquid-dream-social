import { useEffect, useRef, useState, type ReactNode } from "react";
import { Mail, Music2, Pause, Phone, Play } from "lucide-react";
import { RINGS, tierColorOfLevel } from "@/lib/premium";

/** Premium fields every profile select should include to show perks. */
export const PERK_COLUMNS = "premium_tier,premium_until,badge,is_official,profile_accent,profile_ring,profile_song,contact_email,contact_phone";

export type ProfileSong = { title?: string; artist?: string; url: string; artwork?: string };
export type PerkFields = {
  profile_accent?: string | null;
  profile_ring?: string | null;
  profile_song?: ProfileSong | null;
  contact_email?: string | null;
  contact_phone?: string | null;
};

/** The accent colour for a display name, when the owner's plan still covers it. */
export const accentOf = (p: PerkFields | null | undefined, level: number) =>
  level >= 1 && p?.profile_accent && /^#[0-9a-fA-F]{6}$/.test(p.profile_accent) ? p.profile_accent : undefined;

/** Wraps an avatar in the owner's chosen ring. The Founder ring turns slowly. */
export const PremiumRing = ({ ring, level, children }: { ring?: string | null; level: number; children: ReactNode }) => {
  const r = RINGS.find(x => x.id === ring);
  if (!r || level < r.min) return <>{children}</>;
  const css = r.id === "tier" ? tierColorOfLevel(level) : r.css;
  return (
    <div className="relative rounded-full p-[3px]">
      <div
        aria-hidden
        className="absolute inset-0 rounded-full"
        style={{ background: css, animation: r.id === "founder" ? "spin 6s linear infinite" : undefined, boxShadow: r.id === "founder" ? "0 0 14px rgba(232,168,0,.55)" : undefined }}
      />
      <div className="relative rounded-full bg-background p-[2px]">{children}</div>
    </div>
  );
};

/** Profile song (Max and up): a small play pill under the name. */
export const ProfileSongPill = ({ song, level }: { song?: ProfileSong | null; level: number }) => {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => { audio.current?.pause(); }, []);
  if (level < 3 || !song?.url) return null;
  const toggle = () => {
    if (!audio.current) {
      audio.current = new Audio(song.url);
      audio.current.onended = () => setPlaying(false);
    }
    if (playing) { audio.current.pause(); setPlaying(false); }
    else void audio.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  };
  return (
    <button onClick={toggle} className="depth-press mt-2 inline-flex max-w-full items-center gap-2 rounded-full liquid-glass py-1 pl-1 pr-3 text-xs text-foreground">
      {song.artwork ? <img src={song.artwork} alt="" className="h-6 w-6 rounded-full object-cover" /> : <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/20"><Music2 className="h-3.5 w-3.5" /></span>}
      {playing ? <Pause className="h-3.5 w-3.5 shrink-0" /> : <Play className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate">{song.title || "Profile song"}{song.artist ? ` · ${song.artist}` : ""}</span>
    </button>
  );
};

/** Contact button (Max and up): email and/or call. */
export const ContactButtons = ({ p, level }: { p?: PerkFields | null; level: number }) => {
  if (level < 3 || (!p?.contact_email && !p?.contact_phone)) return null;
  return (
    <div className="flex items-stretch gap-2">
      {p.contact_email && (
        <a href={`mailto:${p.contact_email}`} className="depth-press flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl liquid-glass text-sm font-semibold text-foreground">
          <Mail className="h-4 w-4" />Email
        </a>
      )}
      {p.contact_phone && (
        <a href={`tel:${p.contact_phone.replace(/\s/g, "")}`} className="depth-press flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl liquid-glass text-sm font-semibold text-foreground">
          <Phone className="h-4 w-4" />Call
        </a>
      )}
    </div>
  );
};
