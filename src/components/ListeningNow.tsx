import { useEffect, useState } from "react";
import { Music2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { looseDb } from "@/lib/nowPlayingDb";

type NP = { title: string; artist: string | null; artwork: string | null; updated_at: string };

/** "Listening now" pill for a profile. Shows only if the song started within the last 15 minutes. */
const ListeningNow = ({ userId }: { userId: string }) => {
  const [np, setNp] = useState<NP | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { data } = await looseDb.from("now_playing").select("title, artist, artwork, updated_at").eq("user_id", userId).maybeSingle();
      if (alive) setNp(data && Date.now() - new Date(data.updated_at).getTime() < 15 * 60000 ? (data as NP) : null);
    };
    void load();
    const ch = supabase.channel(`np-${userId}`).on("postgres_changes", { event: "*", schema: "public", table: "now_playing", filter: `user_id=eq.${userId}` }, () => void load()).subscribe();
    return () => { alive = false; void supabase.removeChannel(ch); };
  }, [userId]);
  if (!np) return null;
  return (
    <div className="mt-2 inline-flex max-w-full items-center gap-2 rounded-full border border-amber-200/25 bg-black/40 py-1 pl-1 pr-3 text-xs text-amber-100">
      {np.artwork ? <img src={np.artwork} alt="" className="h-6 w-6 rounded-full object-cover" /> : <Music2 className="ml-1.5 h-3.5 w-3.5" />}
      <span className="truncate"><span className="text-white/60">Listening now · </span>{np.title}{np.artist ? ` — ${np.artist}` : ""}</span>
    </div>
  );
};
export default ListeningNow;
