import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Blend as BlendIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { answerBlend, blendError, blendStatus, leaveBlend, listBlends, otherMember, profileNames, type BlendRow } from "./blend";

type Name = { username: string | null; display_name: string | null; avatar_url: string | null };

/** Your Blends: invites to answer, invites you sent, and the Blends you can open. */
const BlendsPage = () => {
  const { user } = useAuth();
  const me = user?.id;
  const navigate = useNavigate();
  const [rows, setRows] = useState<BlendRow[] | null>(null);
  const [names, setNames] = useState<Map<string, Name>>(new Map());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!me) return;
    try {
      const list = await listBlends();
      setRows(list);
      setNames(await profileNames(list.map(b => otherMember(b, me))));
    } catch (e) { toast.error(blendError(e)); setRows([]); }
  }, [me]);
  useEffect(() => { void load(); }, [load]);

  const act = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); await load(); } catch (e) { toast.error(blendError(e)); } finally { setBusy(false); }
  };
  const nameOf = (b: BlendRow) => { const n = names.get(otherMember(b, me!)); return n?.display_name || n?.username || "Someone"; };

  const incoming = (rows ?? []).filter(b => me && blendStatus(b, me) === "incoming");
  const sent = (rows ?? []).filter(b => me && blendStatus(b, me) === "sent");
  const active = (rows ?? []).filter(b => b.status === "active");

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-base font-semibold text-foreground">Blend</h1>
      </div>
      <p className="px-4 pt-4 text-sm text-muted-foreground">A private reel feed made from reels you and a friend both like. Nothing is shared until they accept, and you only see which reels you both like, never what else they liked. Start one from a chat.</p>

      {rows === null && <p className="p-6 text-center text-sm text-muted-foreground">Loading…</p>}
      {rows?.length === 0 && (
        <div className="px-6 py-16 text-center">
          <BlendIcon className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="font-semibold text-foreground">No Blends yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Open a chat and tap the Blend button.</p>
        </div>
      )}

      {incoming.length > 0 && <h2 className="px-4 pb-1 pt-5 text-xs uppercase tracking-wider text-muted-foreground">Invites</h2>}
      {incoming.map(b => (
        <div key={b.id} className="flex items-center gap-3 px-4 py-2">
          <p className="min-w-0 flex-1 text-sm text-foreground"><span className="font-semibold">{nameOf(b)}</span> invited you to a Blend</p>
          <button disabled={busy} onClick={() => void act(() => answerBlend(b.id, true), "Blend started")} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">Accept</button>
          <button disabled={busy} onClick={() => void act(() => answerBlend(b.id, false), "Invite declined")} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground">Decline</button>
        </div>
      ))}

      {active.length > 0 && <h2 className="px-4 pb-1 pt-5 text-xs uppercase tracking-wider text-muted-foreground">Your Blends</h2>}
      {active.map(b => (
        <div key={b.id} className="flex items-center gap-3 px-4 py-2">
          <button onClick={() => navigate(`/blend/${b.id}`)} className="min-w-0 flex-1 text-left text-sm font-semibold text-foreground">You and {nameOf(b)}</button>
          <button disabled={busy} onClick={() => void act(() => leaveBlend(b.id), "You left the Blend")} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground">Leave</button>
        </div>
      ))}

      {sent.length > 0 && <h2 className="px-4 pb-1 pt-5 text-xs uppercase tracking-wider text-muted-foreground">Waiting for an answer</h2>}
      {sent.map(b => (
        <div key={b.id} className="flex items-center gap-3 px-4 py-2">
          <p className="min-w-0 flex-1 text-sm text-foreground">{nameOf(b)}</p>
          <button disabled={busy} onClick={() => void act(() => leaveBlend(b.id), "Invite cancelled")} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground">Cancel</button>
        </div>
      ))}
    </div>
  );
};

export default BlendsPage;
