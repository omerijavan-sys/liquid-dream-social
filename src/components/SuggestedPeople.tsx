import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import VerifiedBadge from "@/components/VerifiedBadge";
import { FollowButton } from "@/components/FollowListDialog";

type Person = { user_id: string; username: string | null; display_name: string | null; avatar_url: string | null; is_verified: boolean; is_official: boolean; badge?: string | null; premium_until?: string | null; premium_tier?: string | null };
const COLS = "user_id, username, display_name, avatar_url, is_verified, is_official, badge, premium_tier, premium_until";

/**
 * "Suggested for you" strip on someone else's profile, like Instagram: people they follow that you don't, topped up with
 * other accounts. Never suggests you, them, or anyone you already follow.
 */
const SuggestedPeople = ({ me, profileId, myFollowing, setMyFollowing }: {
  me: string; profileId: string; myFollowing: Set<string>; setMyFollowing: (s: Set<string>) => void;
}) => {
  const navigate = useNavigate();
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const skip = new Set([me, profileId, ...myFollowing]);
      const { data: theirs } = await supabase.from("follows").select("following_id").eq("follower_id", profileId).limit(60);
      const ids = (theirs ?? []).map((r) => r.following_id).filter((id) => !skip.has(id)).slice(0, 20);
      const [{ data: close }, { data: more }] = await Promise.all([
        ids.length ? supabase.from("profiles").select(COLS).in("user_id", ids) : Promise.resolve({ data: [] as Person[] }),
        supabase.from("profiles").select(COLS).neq("user_id", me).limit(30),
      ]);
      if (cancelled) return;
      const seen = new Set<string>();
      const list = [...((close ?? []) as Person[]), ...((more ?? []) as Person[])].filter((p) => !skip.has(p.user_id) && !seen.has(p.user_id) && seen.add(p.user_id));
      setPeople(list.slice(0, 15));
    })();
    return () => { cancelled = true; };
  }, [me, profileId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!people.length) return null;
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-semibold text-muted-foreground">Suggested for you</p>
      <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {people.map((s) => (
          <div key={s.user_id} className="liquid-glass flex w-[88px] shrink-0 flex-col items-center gap-1 rounded-xl p-1.5">
            <button onClick={() => navigate(`/profile/${s.user_id}`)} aria-label={`Open ${s.username || "user"}'s profile`} className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-border bg-secondary font-bold">
              {s.avatar_url ? <img src={s.avatar_url} alt="" className="h-full w-full object-cover" /> : (s.username || "U")[0].toUpperCase()}
            </button>
            <button onClick={() => navigate(`/profile/${s.user_id}`)} className="flex w-full items-center justify-center gap-0.5 truncate text-center text-[10px] text-foreground/85">
              {s.username || s.display_name}<VerifiedBadge isVerified={s.is_verified} isOfficial={s.is_official} badge={s.badge} premiumUntil={s.premium_until} premiumTier={s.premium_tier} />
            </button>
            <FollowButton targetId={s.user_id} following={myFollowing.has(s.user_id)} onChange={(v) => {
              const n = new Set(myFollowing); if (v) n.add(s.user_id); else n.delete(s.user_id); setMyFollowing(n);
            }} />
          </div>
        ))}
      </div>
    </div>
  );
};

export default SuggestedPeople;
