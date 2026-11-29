import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Trophy, X, Heart, Loader2 } from "lucide-react";
import { rpc, table } from "../shared/ui";

type Challenge = { id: string; title: string; description: string | null; hashtag: string; prize: string | null; ends_at: string };
type Entry = { kind: "post" | "reel"; id: string; user_id: string; username: string | null; display_name: string | null; avatar_url: string | null; thumbnail_url: string | null; media_url: string | null; caption: string | null; likes: number };

const left = (iso: string) => {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "ended";
  const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000);
  return d > 0 ? `${d}d ${h}h left` : `${h}h left`;
};

/** This week's challenge on the home feed: join with one tap (opens Create with the hashtag) and see the live leaderboard. */
const ChallengeBanner = () => {
  const navigate = useNavigate();
  const [c, setC] = useState<Challenge | null>(null);
  const [board, setBoard] = useState<Entry[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    void table("challenges").select("id, title, description, hashtag, prize, ends_at").lte("starts_at", new Date().toISOString()).gt("ends_at", new Date().toISOString()).order("ends_at").limit(1).maybeSingle()
      .then(({ data }: { data: Challenge | null }) => setC(data));
  }, []);
  useEffect(() => {
    if (!open || !c) return;
    setBoard(null);
    void rpc<Entry[]>("challenge_leaderboard", { _challenge: c.id, _limit: 20 }).then(({ data }) => setBoard(data ?? []));
  }, [open, c]);

  if (!c) return null;
  const join = () => navigate("/create", { state: { caption: `#${c.hashtag} ` } });

  return (
    <>
      <div className="mx-4 mb-4 overflow-hidden rounded-3xl border border-amber-200/25 bg-[linear-gradient(135deg,rgba(251,191,36,.18),rgba(168,85,247,.16))] p-4 backdrop-blur-xl">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500"><Trophy className="h-6 w-6 text-black" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/90">Weekly challenge · {left(c.ends_at)}</p>
            <p className="truncate text-base font-bold">{c.title}</p>
            {c.description && <p className="mt-0.5 line-clamp-2 text-xs text-white/70">{c.description}</p>}
            {c.prize && <p className="mt-1 text-xs font-semibold text-amber-200">🏆 {c.prize}</p>}
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <button onClick={join} className="flex-1 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 py-2.5 text-sm font-bold text-black">Join #{c.hashtag}</button>
          <button onClick={() => setOpen(true)} className="flex-1 rounded-2xl bg-white/10 py-2.5 text-sm font-semibold">Leaderboard</button>
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/10 bg-zinc-950 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-white">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-lg font-bold">#{c.hashtag} leaderboard</p>
              <button aria-label="Close" onClick={() => setOpen(false)}><X className="h-5 w-5" /></button>
            </div>
            {!board && <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>}
            {board?.length === 0 && <p className="py-8 text-center text-sm text-white/60">No entries yet. Be the first: post with #{c.hashtag}.</p>}
            <div className="space-y-2">
              {board?.map((e, i) => (
                <button key={e.id} onClick={() => navigate(e.kind === "reel" ? `/reels?id=${e.id}` : `/profile/${e.user_id}`)} className="flex w-full items-center gap-3 rounded-2xl bg-white/[0.05] p-2.5 text-left">
                  <span className={`w-6 text-center text-sm font-bold ${i < 3 ? "text-amber-300" : "text-white/60"}`}>{i + 1}</span>
                  {e.thumbnail_url || (e.kind === "post" && e.media_url) ? <img src={(e.thumbnail_url || e.media_url)!} alt="" className="h-12 w-12 rounded-xl object-cover" /> : <span className="h-12 w-12 rounded-xl bg-white/10" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{e.display_name || e.username}</p>
                    <p className="truncate text-xs text-white/60">{e.caption}</p>
                  </div>
                  <span className="flex items-center gap-1 text-xs font-semibold"><Heart className="h-3.5 w-3.5 fill-rose-500 text-rose-500" />{e.likes}</span>
                </button>
              ))}
            </div>
            <button onClick={join} className="mt-4 w-full rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 py-3 text-sm font-bold text-black">Enter the challenge</button>
          </div>
        </div>
      )}
    </>
  );
};
export default ChallengeBanner;
