import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

type Request = { requester_id: string; created_at: string; name: string; display_name: string | null; avatar_url: string | null };

/** People asking to follow your private account. Approve to let them see your posts, reels and stories. */
const FollowRequests = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [requests, setRequests] = useState<Request[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase.from("follow_requests").select("requester_id, created_at").eq("target_id", user.id).order("created_at", { ascending: false }).limit(200);
    const rows = data ?? [];
    const { data: profiles } = rows.length
      ? await supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", rows.map((r) => r.requester_id))
      : { data: [] };
    const byId = new Map((profiles ?? []).map((p) => [p.user_id, p]));
    setRequests(rows.map((r) => {
      const p = byId.get(r.requester_id);
      return { ...r, name: p?.username || p?.display_name || "Primegram member", display_name: p?.display_name ?? null, avatar_url: p?.avatar_url ?? null };
    }));
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  const respond = async (requesterId: string, accept: boolean) => {
    setBusy(requesterId);
    const { error } = await supabase.rpc("respond_follow_request", { p_requester: requesterId, p_accept: accept });
    setBusy(null);
    if (error) { toast.error("Couldn't update the request. Try again."); return; }
    setRequests((r) => r.filter((x) => x.requester_id !== requesterId));
    toast.success(accept ? "Request approved" : "Request removed");
  };

  if (!requests.length) return null;
  return (
    <section aria-labelledby="follow-requests-heading" className="px-5 pt-4">
      <h2 id="follow-requests-heading" className="mb-2 text-sm font-semibold text-foreground">Follow requests · {requests.length}</h2>
      <ul className="space-y-1">
        {requests.map((r) => (
          <li key={r.requester_id} className="flex items-center gap-3 py-1.5">
            <button type="button" onClick={() => navigate(`/profile/${r.requester_id}`)} aria-label={`Open ${r.name}'s profile`} className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-sm font-bold">
              {r.avatar_url ? <img src={r.avatar_url} alt="" className="h-full w-full object-cover" /> : r.name[0]?.toUpperCase()}
            </button>
            <button type="button" onClick={() => navigate(`/profile/${r.requester_id}`)} className="min-w-0 flex-1 text-left">
              <p className="truncate text-sm font-semibold text-foreground">{r.name}</p>
              {r.display_name && r.display_name !== r.name && <p className="truncate text-xs text-muted-foreground">{r.display_name}</p>}
            </button>
            <Button size="sm" className="h-8 px-3 text-xs" disabled={busy === r.requester_id} onClick={() => void respond(r.requester_id, true)}>Confirm</Button>
            <Button size="sm" variant="secondary" className="h-8 px-3 text-xs" disabled={busy === r.requester_id} onClick={() => void respond(r.requester_id, false)}>Delete</Button>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default FollowRequests;
