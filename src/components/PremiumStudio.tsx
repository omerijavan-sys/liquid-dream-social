import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Check, Loader2, Lock, Music2, Search, ShieldCheck, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ACCENTS, RINGS, TIERS, WALLPAPERS, tierColorOfLevel, usePremium } from "@/lib/premium";
import { PremiumRing, type ProfileSong } from "@/components/ProfilePerks";
import { getChatWallpaper, setChatWallpaper } from "@/lib/chatWallpaper";
import { getHdUploads, setHdUploads } from "@/lib/mediaCompress";
import { searchGlobalMusic, type GlobalMusicTrack } from "@/services/GlobalMusicService";

const box = "rounded-2xl border border-white/10 bg-[#0b0c0f]/75 p-4";
const needName = (lvl: number) => TIERS[lvl - 1]?.name ?? "Premium";

const Locked = ({ need }: { need: number }) => (
  <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/70"><Lock className="h-3 w-3" />{needName(need)}</span>
);

const Section = ({ title, icon, need, level, children }: { title: string; icon: React.ReactNode; need: number; level: number; children: React.ReactNode }) => (
  <div className={box}>
    <div className="mb-3 flex items-center justify-between gap-2">
      <p className="flex items-center gap-2 text-sm font-bold text-white">{icon}{title}</p>
      {level < need && <Locked need={need} />}
    </div>
    <div className={level < need ? "pointer-events-none opacity-45" : ""}>{children}</div>
  </div>
);

type Mine = { avatar_url: string | null; profile_accent: string | null; profile_ring: string | null; profile_song: ProfileSong | null; contact_email: string | null; contact_phone: string | null };
type Insights = {
  days: number; profile_visits: number; followers_gained: number; followers_total: number; posts: number;
  views: number; likes: number; comments: number; story_views: number;
  daily_followers: { day: string; n: number }[];
  top_posts: { id: string; thumb: string | null; media_type: string; views: number; likes: number; comments: number }[];
};

/** Everything a Premium member can switch on, in one place on the Premium page. */
const PremiumStudio = () => {
  const { user } = useAuth();
  const { level } = usePremium();
  const qc = useQueryClient();
  const mine = useQuery({
    queryKey: ["my-perk-fields", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("avatar_url, profile_accent, profile_ring, profile_song, contact_email, contact_phone").eq("user_id", user!.id).maybeSingle();
      return data as unknown as Mine | null;
    },
  });
  const save = async (patch: Partial<Mine>, msg = "Saved") => {
    if (!user) return false;
    const { data, error } = await supabase.from("profiles").update(patch as never).eq("user_id", user.id).select("profile_accent, profile_ring, profile_song, contact_email, contact_phone").maybeSingle();
    if (error) { toast.error(error.message); return false; }
    // The server quietly keeps the old value when a plan doesn't cover a change.
    const got = data as Record<string, unknown> | null;
    const kept = got && Object.entries(patch).some(([k, v]) => JSON.stringify(got[k] ?? null) !== JSON.stringify(v ?? null));
    if (kept) { toast.error("Your plan doesn't include that yet"); return false; }
    toast.success(msg);
    void qc.invalidateQueries({ queryKey: ["my-perk-fields", user.id] });
    return true;
  };

  const m = mine.data;
  const [wall, setWall] = useState(getChatWallpaper());
  const [hd, setHd] = useState(getHdUploads());
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  useEffect(() => { setEmail(m?.contact_email ?? ""); setPhone(m?.contact_phone ?? ""); }, [m?.contact_email, m?.contact_phone]);

  const [songQ, setSongQ] = useState("");
  const [songs, setSongs] = useState<GlobalMusicTrack[]>([]);
  const [searching, setSearching] = useState(false);
  const findSongs = async () => {
    if (!songQ.trim()) return;
    setSearching(true);
    try { setSongs((await searchGlobalMusic(songQ.trim(), 8)).filter(t => t.streamUrl?.startsWith("https://"))); }
    catch { toast.error("Couldn't search music"); }
    finally { setSearching(false); }
  };

  const insights = useQuery({
    queryKey: ["my-insights", user?.id],
    enabled: !!user && level >= 2,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("my_insights", { _days: 30 });
      if (error) throw error;
      return data as Insights;
    },
  });
  const watch = useQuery({
    queryKey: ["my-impersonation-watch", user?.id],
    enabled: !!user && level >= 3,
    queryFn: async () => {
      const { data } = await (supabase.rpc as any)("my_impersonation_watch");
      return (data as number | null) ?? 0;
    },
  });

  if (!user || level < 1) return null;
  const tickColor = tierColorOfLevel(level);
  const i = insights.data;
  const maxDaily = Math.max(1, ...(i?.daily_followers ?? []).map(d => d.n));

  return (
    <div className="space-y-3">
      <p className="px-1 pt-2 text-xs font-bold uppercase tracking-wider text-white/50">Your Premium</p>

      <Section title="Profile look" icon={<Sparkles className="h-4 w-4" style={{ color: tickColor }} />} need={1} level={level}>
        <p className="mb-2 text-xs text-white/60">Name colour</p>
        <div className="mb-4 flex flex-wrap gap-2">
          <button onClick={() => void save({ profile_accent: null }, "Name colour reset")} aria-label="No colour" className={`flex h-8 w-8 items-center justify-center rounded-full border border-white/25 ${!m?.profile_accent ? "ring-2 ring-white" : ""}`}><X className="h-3.5 w-3.5 text-white/70" /></button>
          {ACCENTS.map(c => (
            <button key={c} onClick={() => void save({ profile_accent: c }, "Name colour saved")} aria-label={c} className={`h-8 w-8 rounded-full ${m?.profile_accent === c ? "ring-2 ring-white ring-offset-2 ring-offset-black" : ""}`} style={{ background: c }} />
          ))}
        </div>
        <p className="mb-2 text-xs text-white/60">Profile ring</p>
        <div className="flex flex-wrap gap-3">
          <button onClick={() => void save({ profile_ring: null }, "Ring removed")} className="flex flex-col items-center gap-1 text-[10px] text-white/70">
            <span className={`flex h-12 w-12 items-center justify-center rounded-full border border-white/25 ${!m?.profile_ring ? "ring-2 ring-white" : ""}`}><X className="h-4 w-4" /></span>None
          </button>
          {RINGS.map(r => {
            const lockedRing = level < r.min;
            return (
              <button key={r.id} onClick={() => lockedRing ? toast.info(`The ${r.name} ring comes with ${needName(r.min)}`) : void save({ profile_ring: r.id }, "Ring saved")} className="flex w-14 flex-col items-center gap-1 text-center text-[10px] text-white/70">
                <span className={`relative ${m?.profile_ring === r.id ? "rounded-full ring-2 ring-white ring-offset-2 ring-offset-black" : ""}`}>
                  <PremiumRing ring={r.id} level={lockedRing ? 4 : level}>
                    <span className="block h-10 w-10 overflow-hidden rounded-full bg-white/10">{m?.avatar_url && <img src={m.avatar_url} alt="" className="h-full w-full object-cover" />}</span>
                  </PremiumRing>
                  {lockedRing && <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black text-white"><Lock className="h-2.5 w-2.5" /></span>}
                </span>
                {r.name.replace(" (animated)", "")}
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Chat wallpaper" icon={<Sparkles className="h-4 w-4 text-white/80" />} need={1} level={level}>
        <p className="mb-2 text-xs text-white/60">Shown behind your chats on this device. Premium reactions (💎 👑 🦁 …) are on too.</p>
        <div className="grid grid-cols-4 gap-2">
          {WALLPAPERS.map(w => (
            <button key={w.id} onClick={() => { setChatWallpaper(w.id); setWall(w.id); }} className={`flex h-16 items-end justify-center rounded-xl border border-white/15 bg-black/60 pb-1 text-[10px] text-white/80 ${wall === w.id ? "ring-2 ring-white" : ""}`} style={{ background: w.css ? `${w.css}, #0b0c0f` : undefined }}>
              {w.name}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Insights · last 30 days" icon={<BarChart3 className="h-4 w-4 text-white/80" />} need={2} level={level}>
        {level < 2 ? <p className="text-xs text-white/60">See profile visits, reach, follower growth and your top posts.</p>
          : insights.isLoading ? <div className="flex justify-center py-4"><Loader2 className="h-4 w-4 animate-spin text-white/60" /></div>
          : !i ? <p className="text-xs text-white/60">Insights aren't available right now.</p>
          : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                {[["Profile visits", i.profile_visits], ["New followers", i.followers_gained], ["Followers", i.followers_total], ["Views", i.views], ["Likes", i.likes], ["Comments", i.comments], ["Story views", i.story_views], ["Posts", i.posts]].map(([k, v]) => (
                  <div key={k as string} className="rounded-xl bg-white/[0.05] p-2"><p className="text-base font-bold text-white">{Number(v ?? 0).toLocaleString()}</p><p className="text-[10px] text-white/55">{k}</p></div>
                ))}
              </div>
              {i.daily_followers.length > 0 && (
                <div>
                  <p className="mb-1 text-[11px] text-white/55">New followers by day</p>
                  <div className="flex h-14 items-end gap-0.5">
                    {i.daily_followers.map(d => <div key={d.day} title={`${d.day}: ${d.n}`} className="flex-1 rounded-t" style={{ height: `${Math.max(8, (d.n / maxDaily) * 100)}%`, background: tickColor }} />)}
                  </div>
                </div>
              )}
              {i.top_posts.length > 0 && (
                <div>
                  <p className="mb-1 text-[11px] text-white/55">Top posts</p>
                  <div className="flex gap-2 overflow-x-auto">
                    {i.top_posts.map(p => (
                      <a key={p.id} href={`/?post=${p.id}`} className="relative h-20 w-16 shrink-0 overflow-hidden rounded-lg bg-white/10">
                        {p.thumb && (p.media_type === "video" || p.media_type === "reel" ? <video src={p.thumb} muted playsInline preload="metadata" className="h-full w-full object-cover" /> : <img src={p.thumb} alt="" className="h-full w-full object-cover" />)}
                        <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[9px] text-white">♥ {p.likes} · 👁 {p.views ?? 0}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
      </Section>

      <Section title="Uploads in HD" icon={<Sparkles className="h-4 w-4 text-white/80" />} need={2} level={level}>
        <label className="flex items-center justify-between gap-3 text-xs text-white/70">
          Post photos up to 4K and videos in 1080p with less compression.
          <input type="checkbox" checked={hd && level >= 2} onChange={e => { setHdUploads(e.target.checked); setHd(e.target.checked); }} className="h-5 w-5 accent-[#0866FF]" />
        </label>
      </Section>

      <Section title="Profile song" icon={<Music2 className="h-4 w-4 text-white/80" />} need={3} level={level}>
        {m?.profile_song?.url && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] p-2 text-xs text-white">
            <span className="truncate">♪ {m.profile_song.title}{m.profile_song.artist ? ` · ${m.profile_song.artist}` : ""}</span>
            <button onClick={() => void save({ profile_song: null }, "Profile song removed")} className="text-red-300">Remove</button>
          </div>
        )}
        <div className="flex gap-2">
          <Input value={songQ} onChange={e => setSongQ(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void findSongs(); }} placeholder="Search a song" className="h-9 border-white/15 bg-black/40 text-white" />
          <Button size="sm" onClick={() => void findSongs()} disabled={searching} className="h-9 rounded-xl">{searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}</Button>
        </div>
        {songs.length > 0 && (
          <div className="mt-2 max-h-56 space-y-1 overflow-y-auto">
            {songs.map(t => (
              <button key={t.id} onClick={() => { void save({ profile_song: { title: t.title, artist: t.artist, url: t.streamUrl, artwork: t.artwork } }, "Profile song saved").then(ok => { if (ok) setSongs([]); }); }} className="flex w-full items-center gap-2 rounded-xl p-1.5 text-left hover:bg-white/5">
                {t.artwork ? <img src={t.artwork} alt="" className="h-9 w-9 rounded-lg object-cover" /> : <span className="h-9 w-9 rounded-lg bg-white/10" />}
                <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-white">{t.title}</span><span className="block truncate text-[11px] text-white/55">{t.artist}</span></span>
              </button>
            ))}
          </div>
        )}
      </Section>

      <Section title="Contact button" icon={<Check className="h-4 w-4 text-white/80" />} need={3} level={level}>
        <p className="mb-2 text-xs text-white/60">Adds Email and Call buttons to your profile. Leave a box empty to hide it.</p>
        <div className="space-y-2">
          <Input value={email} onChange={e => setEmail(e.target.value)} placeholder="Business email" type="email" className="h-9 border-white/15 bg-black/40 text-white" />
          <Input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Phone, e.g. +254 712 345 678" type="tel" className="h-9 border-white/15 bg-black/40 text-white" />
          <Button size="sm" className="h-9 w-full rounded-xl" onClick={() => {
            const e = email.trim() || null, p = phone.trim() || null;
            if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { toast.error("Enter a valid email"); return; }
            if (p && !/^\+?[0-9 ]{9,16}$/.test(p)) { toast.error("Enter a valid phone number"); return; }
            void save({ contact_email: e, contact_phone: p }, "Contact button saved");
          }}>Save contact</Button>
        </div>
      </Section>

      <Section title="Impersonation protection" icon={<ShieldCheck className="h-4 w-4 text-emerald-300" />} need={3} level={level}>
        <p className="text-xs text-white/70">
          {level < 3 ? "Primegram watches for accounts copying your name and username."
            : watch.data ? `${watch.data} lookalike account${watch.data === 1 ? " is" : "s are"} flagged to Primegram's team for review.`
            : "Active. No lookalike accounts found. Primegram's team is alerted if one appears."}
        </p>
        {level >= 3 && <p className="mt-1 text-[11px] text-white/50">Your support requests also go to the front of the queue.</p>}
      </Section>
    </div>
  );
};

export default PremiumStudio;
