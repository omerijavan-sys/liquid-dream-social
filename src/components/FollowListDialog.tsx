import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import VerifiedBadge from "@/components/VerifiedBadge";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { followErrorMessage, followUser, unfollowUser } from "@/lib/follow";

type Person = { user_id: string; username: string | null; display_name: string | null; avatar_url: string | null; is_verified: boolean; is_official: boolean; badge?: string | null; premium_until?: string | null; premium_tier?: string | null };

/** Follow / Following / Requested (private accounts approve requests before you follow them). */
export const FollowButton = ({ targetId, following, requested = false, onChange, onRequestedChange }: {
  targetId: string; following: boolean; requested?: boolean;
  onChange: (v: boolean) => void; onRequestedChange?: (v: boolean) => void;
}) => {
  const { user } = useAuth();
  const [pending, setPending] = useState(requested);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPending(requested); }, [requested]);
  const toggle = async () => {
    if (!user || busy) return;
    setBusy(true);
    try {
      if (following || pending) {
        await unfollowUser(targetId);
        if (following) onChange(false);
        setPending(false); onRequestedChange?.(false);
      } else if ((await followUser(targetId)) === "requested") {
        setPending(true); onRequestedChange?.(true);
        toast.success("Follow request sent");
      } else onChange(true);
    } catch (e) { toast.error(followErrorMessage(e)); }
    setBusy(false);
  };
  return (
    <Button size="sm" variant={following || pending ? "secondary" : "default"} onClick={toggle} disabled={busy} className="h-7 px-3 text-xs">
      {following ? "Following" : pending ? "Requested" : "Follow"}
    </Button>
  );
};

export const PersonRow = ({ p, following, onToggle }: { p: Person; following: boolean; onToggle: (v: boolean) => void }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  return (
    <div className="flex items-center gap-3 py-2">
      <button onClick={() => navigate(`/profile/${p.user_id}`)} aria-label={`Open ${p.username || "user"}'s profile`} className="w-10 h-10 shrink-0 rounded-full bg-secondary overflow-hidden flex items-center justify-center text-sm font-bold">
        {p.avatar_url ? <img src={p.avatar_url} alt="" className="w-full h-full object-cover" /> : (p.username || "U")[0].toUpperCase()}
      </button>
      <button onClick={() => navigate(`/profile/${p.user_id}`)} className="flex-1 min-w-0 text-left">
        <p className="text-sm font-semibold text-foreground truncate flex items-center gap-1">{p.username || "user"}<VerifiedBadge isVerified={p.is_verified} isOfficial={p.is_official} badge={p.badge} premiumUntil={p.premium_until} premiumTier={p.premium_tier} /></p>
        <p className="text-xs text-muted-foreground truncate">{p.display_name}</p>
      </button>
      {user?.id !== p.user_id && <FollowButton targetId={p.user_id} following={following} onChange={onToggle} />}
    </div>
  );
};

const FollowListDialog = ({ open, onOpenChange, mode, userId, myFollowing, setMyFollowing }: {
  open: boolean; onOpenChange: (v: boolean) => void; mode: "followers" | "following"; userId: string;
  myFollowing: Set<string>; setMyFollowing: (s: Set<string>) => void;
}) => {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!open) return;
    (async () => {
      const col = mode === "followers" ? "following_id" : "follower_id";
      const other = mode === "followers" ? "follower_id" : "following_id";
      const { data } = await supabase.from("follows").select(other).eq(col, userId);
      const ids = (data || []).map((r: any) => r[other]);
      if (!ids.length) return setPeople([]);
      const { data: ps } = await supabase.from("profiles").select("user_id, username, display_name, avatar_url, is_verified, is_official, badge, premium_tier, premium_until").in("user_id", ids);
      setPeople((ps as Person[]) || []);
    })();
  }, [open, mode, userId]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="capitalize">{mode}</DialogTitle></DialogHeader>
        {people.length === 0 ? <p className="text-sm text-muted-foreground py-6 text-center">No one here yet</p> :
          people.map(p => (
            <PersonRow key={p.user_id} p={p} following={myFollowing.has(p.user_id)} onToggle={v => {
              const n = new Set(myFollowing); v ? n.add(p.user_id) : n.delete(p.user_id); setMyFollowing(n);
            }} />
          ))}
      </DialogContent>
    </Dialog>
  );
};

export default FollowListDialog;
