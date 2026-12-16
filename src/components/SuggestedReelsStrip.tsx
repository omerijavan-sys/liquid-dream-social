import { useEffect, useState } from "react";
import { Clapperboard, Eye, Play, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { getBlockedIds } from "@/utils/blocks";
import VerifiedBadge from "@/components/VerifiedBadge";

type Reel = {
  id: string; user_id: string; video_url: string; thumbnail_url: string | null; caption: string | null; views_count: number | null;
  profile?: { username: string | null; display_name: string | null; avatar_url: string | null; is_verified: boolean | null; is_official: boolean | null; badge: string | null; premium_tier: string | null; premium_until: string | null };
};
const DISMISS_KEY = "primegram:reelsStripDismissedAt";
const compact = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K` : String(n));

/** "Reels for you" on Home: a swipeable row of popular recent reels, built like "People to follow". Covers only, no autoplay. */
const SuggestedReelsStrip = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [reels, setReels] = useState<Reel[]>([]);

  useEffect(() => {
    if (!user) return;
    try { const t = Number(localStorage.getItem(DISMISS_KEY) || 0); if (Date.now() - t < 86400_000) return; } catch { /* storage unavailable */ }
    let dead = false;
    void (async () => {
      try {
        const since = new Date(Date.now() - 30 * 86400_000).toISOString();
        const [{ data }, blocked] = await Promise.all([
          supabase.from("reels").select("id, user_id, video_url, thumbnail_url, caption, views_count")
            .is("source_post_id", null).neq("user_id", user.id).gte("created_at", since)
            .order("views_count", { ascending: false }).limit(16),
          getBlockedIds(),
        ]);
        const rows = ((data ?? []) as Reel[]).filter((r) => !blocked.has(r.user_id)).slice(0, 12);
        if (rows.length < 2) return;
        const { data: profs } = await supabase.from("profiles")
          .select("user_id, username, display_name, avatar_url, is_verified, is_official, badge, premium_tier, premium_until")
          .in("user_id", [...new Set(rows.map((r) => r.user_id))]);
        const byId = new Map((profs ?? []).map((p) => [p.user_id, p]));
        if (!dead) setReels(rows.map((r) => ({ ...r, profile: byId.get(r.user_id) as Reel["profile"] })));
      } catch { /* optional module */ }
    })();
    return () => { dead = true; };
  }, [user]);

  const dismiss = () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* storage unavailable */ } setReels([]); };

  if (!reels.length) return null;
  return (
    <section className="mb-4" aria-label="Reels for you">
      <div className="mx-4 mb-2 flex items-center gap-1.5">
        <Clapperboard className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-bold">Reels for you</h2>
        <button onClick={() => navigate("/reels")} className="ml-auto text-xs font-semibold text-primary">See all</button>
        <button onClick={dismiss} aria-label="Hide reels" className="rounded-full p-1 text-muted-foreground"><X className="h-4 w-4" /></button>
      </div>
      <div className="flex gap-2.5 overflow-x-auto px-4 pb-1 scrollbar-none">
        {reels.map((r) => {
          const name = r.profile?.username || r.profile?.display_name || "user";
          return (
            <button key={r.id} onClick={() => navigate(`/reels?r=${r.id}`)} aria-label={`Play reel by ${name}`}
              className="liquid-glass relative aspect-[9/16] w-32 shrink-0 overflow-hidden rounded-2xl text-left">
              {r.thumbnail_url
                ? <img src={r.thumbnail_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                : <video src={`${r.video_url}#t=0.5`} preload="metadata" muted playsInline className="absolute inset-0 h-full w-full object-cover" />}
              <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-black/75" />
              <Play className="absolute right-2 top-2 h-4 w-4 fill-white text-white drop-shadow" />
              <div className="absolute inset-x-2 bottom-2 space-y-1">
                <p className="flex items-center gap-1 text-[11px] font-semibold text-white">
                  <span className="truncate">{name}</span>
                  <VerifiedBadge isVerified={r.profile?.is_verified} isOfficial={r.profile?.is_official} badge={r.profile?.badge} premiumTier={r.profile?.premium_tier} premiumUntil={r.profile?.premium_until} className="[&_svg]:h-3 [&_svg]:w-3" />
                </p>
                <p className="flex items-center gap-1 text-[10px] text-white/85"><Eye className="h-3 w-3" />{compact(r.views_count ?? 0)}</p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
export default SuggestedReelsStrip;
