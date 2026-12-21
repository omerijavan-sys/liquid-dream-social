import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Crown, Loader2, Sparkles, Trophy } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import LiquidBackground from "@/components/LiquidBackground";
import VerifiedBadge from "@/components/VerifiedBadge";
import { auraGlowStyle, levelFor } from "@/components/ProfileDashboards";
import { AURA_REFRESH_EVENT } from "@/components/BoostAuraDialog";

type Row = {
  pos: number; rank: number; total: number; user_id: string;
  username: string | null; display_name: string | null; avatar_url: string | null;
  is_verified: boolean; is_official: boolean; badge: string | null; premium_tier: string | null; premium_until: string | null;
  aura: number;
};
type Mine = { pos: number; rank: number; total: number; aura: number };

const PAGE = 50;
const MEDAL = ["from-yellow-300 to-amber-500", "from-slate-200 to-slate-400", "from-orange-300 to-orange-600"];
const short = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}K` : n.toLocaleString());

/* eslint-disable @typescript-eslint/no-explicit-any */
const fetchPage = async (offset: number, limit = PAGE): Promise<Row[]> => {
  const { data, error } = await (supabase.rpc as any)("aura_leaderboard_page", { _offset: offset, _limit: limit });
  if (error) throw error;
  return ((data ?? []) as Row[]).map((r) => ({ ...r, pos: Number(r.pos), rank: Number(r.rank), total: Number(r.total), aura: Number(r.aura) }));
};
const fetchMine = async (): Promise<Mine | null> => {
  const { data } = await (supabase.rpc as any)("my_aura_place");
  const r = Array.isArray(data) ? data[0] : data;
  return r ? { pos: Number(r.pos), rank: Number(r.rank), total: Number(r.total), aura: Number(r.aura) } : null;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Small pill in the colour of the person's Aura level (Spark, Glow, Radiant, Blazing, Legend). */
const LevelChip = ({ aura }: { aura: number }) => {
  const l = levelFor(aura);
  return <span className={`shrink-0 rounded-full bg-gradient-to-r ${l.color} px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm`}>{l.name}</span>;
};

const Avatar = ({ url, aura, size = "h-11 w-11" }: { url: string | null; aura: number; size?: string }) => (
  <span style={auraGlowStyle(aura)} className={`${size} shrink-0 overflow-hidden rounded-full`}>
    {url ? <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
      : <span className={`block h-full w-full bg-gradient-to-br ${levelFor(aura).color}`} />}
  </span>
);

const RankBadge = ({ rank }: { rank: number }) => (
  <span className={`flex h-8 min-w-8 shrink-0 items-center justify-center rounded-full px-1.5 text-sm font-extrabold tabular-nums ${rank <= 3 ? `bg-gradient-to-br ${MEDAL[rank - 1]} text-black` : "bg-white/10 text-foreground"}`}>
    {rank === 1 ? <Crown className="h-4 w-4" /> : rank}
  </span>
);

/** Every person on Primegram X ranked by Aura points. Ranked on the server and loaded 50 at a time. */
const AuraLeaderboardPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [mine, setMine] = useState<Mine | null>(null);
  const [flash, setFlash] = useState(false);
  const loaded = useRef(0); // highest list position fetched so far
  const busy = useRef(false);
  const sentinel = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async (limit = PAGE) => {
    if (busy.current) return [] as Row[];
    busy.current = true; setLoading(true); setFailed(false);
    try {
      const next = await fetchPage(loaded.current, limit);
      if (next.length) loaded.current = next[next.length - 1].pos;
      if (next.length < limit) setDone(true);
      setRows((r) => [...r, ...next]);
      return next;
    } catch {
      setFailed(true);
      return [] as Row[];
    } finally {
      busy.current = false; setLoading(false);
    }
  }, []);

  const reload = useCallback(() => {
    loaded.current = 0; setRows([]); setDone(false);
    void loadMore();
    void fetchMine().then(setMine).catch(() => setMine(null));
  }, [loadMore]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    window.addEventListener(AURA_REFRESH_EVENT, reload);
    return () => window.removeEventListener(AURA_REFRESH_EVENT, reload);
  }, [reload]);

  // Infinite scroll: load the next 50 when the bottom of the list comes into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || done || failed) return;
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) void loadMore(); }, { rootMargin: "600px 0px" });
    obs.observe(el);
    return () => obs.disconnect();
  }, [done, failed, loadMore, rows.length]);

  // Tap your pinned row: load down to your place if needed, then scroll to it.
  const jumpToMe = async () => {
    if (!mine) return;
    let guard = 0;
    while (loaded.current < mine.pos && guard++ < 50) {
      const got = await loadMore(Math.min(100, mine.pos - loaded.current + 10));
      if (!got.length) break;
    }
    requestAnimationFrame(() => {
      document.getElementById(`aura-row-${user?.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlash(true); window.setTimeout(() => setFlash(false), 1600);
    });
  };

  const total = mine?.total ?? rows[0]?.total ?? null;
  const top = Math.max(1, rows[0]?.aura ?? 1);
  const me = rows.find((r) => r.user_id === user?.id);

  return (
    <div className="relative min-h-screen bg-background">
      <LiquidBackground />
      <div className="liquid-glass-elevated safe-area-top sticky top-0 z-20">
        <div className="flex items-center gap-3 px-5 py-4">
          <button onClick={() => navigate(-1)} aria-label="Back" className="depth-press"><ArrowLeft className="h-5 w-5 text-foreground" /></button>
          <Sparkles className="h-5 w-5 text-fuchsia-400" />
          <span className="text-base font-bold text-foreground">Aura Leaderboard</span>
          <span className="ml-auto text-[11px] text-muted-foreground">{total !== null ? `${total.toLocaleString()} people` : ""}</span>
        </div>
        {mine && (
          <button onClick={() => void jumpToMe()} className="mx-4 mb-3 flex w-[calc(100%-2rem)] items-center gap-3 rounded-2xl border border-fuchsia-300/30 bg-gradient-to-r from-violet-500/25 to-fuchsia-500/25 p-2.5 text-left">
            <span className="text-xl font-black tabular-nums text-amber-300">#{mine.rank.toLocaleString()}</span>
            <Avatar url={me?.avatar_url ?? null} aura={mine.aura} size="h-9 w-9" />
            <span className="min-w-0 flex-1 text-xs text-foreground">
              <strong className="block text-sm">Your Aura rank</strong>
              of {mine.total.toLocaleString()} · {mine.aura.toLocaleString()} pts
            </span>
            <LevelChip aura={mine.aura} />
          </button>
        )}
      </div>

      <div className="relative z-10 space-y-2 px-4 pb-24 pt-4">
        <p className="text-xs text-muted-foreground">Everyone on Primegram X, ranked by Aura points. People with the same points share a rank. Tap your rank to jump to yourself.</p>
        <button onClick={() => navigate("/top")} className="flex items-center gap-1 text-xs font-semibold text-amber-300"><Trophy className="h-3.5 w-3.5" /> This week's Top Creators</button>

        {rows.map((r) => {
          const isMe = r.user_id === user?.id;
          const name = r.display_name || r.username || "Primegram user";
          return (
            <button key={r.user_id} id={`aura-row-${r.user_id}`} onClick={() => navigate(isMe ? "/profile" : `/profile/${r.user_id}`)}
              className={`liquid-glass flex w-full items-center gap-3 rounded-2xl p-3 text-left transition ${isMe ? "ring-2 ring-fuchsia-400/70" : ""} ${isMe && flash ? "aura-glow" : ""}`}>
              <RankBadge rank={r.rank} />
              <Avatar url={r.avatar_url} aura={r.aura} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1">
                  <span className="truncate text-sm font-bold text-foreground">{name}{isMe ? " (you)" : ""}</span>
                  <VerifiedBadge isVerified={r.is_verified} isOfficial={r.is_official} badge={r.badge} premiumTier={r.premium_tier} premiumUntil={r.premium_until} className="[&_svg]:h-3.5 [&_svg]:w-3.5" />
                </span>
                <span className="mt-1 flex items-center gap-2">
                  <LevelChip aura={r.aura} />
                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                    <span className={`block h-full rounded-full bg-gradient-to-r ${levelFor(r.aura).color}`} style={{ width: `${Math.max(2, (r.aura / top) * 100)}%` }} />
                  </span>
                </span>
              </span>
              <span className="text-right"><span className="block text-sm font-extrabold tabular-nums text-foreground">{short(r.aura)}</span><span className="text-[10px] text-muted-foreground">aura</span></span>
            </button>
          );
        })}

        {loading && rows.length === 0 && Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-white/5" />)}
        {loading && rows.length > 0 && <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>}
        {failed && (
          <div className="py-6 text-center text-sm text-muted-foreground">
            Couldn't load the leaderboard. <button onClick={() => void loadMore()} className="font-semibold text-primary">Try again</button>
          </div>
        )}
        {done && !failed && rows.length === 0 && <p className="py-16 text-center text-sm text-muted-foreground">No one is ranked yet.</p>}
        {done && rows.length > 0 && <p className="py-4 text-center text-[11px] text-muted-foreground">That's everyone.</p>}
        <div ref={sentinel} />
      </div>
    </div>
  );
};
export default AuraLeaderboardPage;
