import { isPlayBuild } from "@/utils/playStore";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatCoins } from "@/lib/coins";

export interface AuraPack { id: string; name: string; points: number; price_kes: number }

/** Tells every Aura card on screen to read the person's Aura again (after a pack is bought). */
export const AURA_REFRESH_EVENT = "aura:refresh";

/** How often a person may boost: one pack every 7 days on Ultra, every 30 days otherwise (enforced in buy_aura_pack). */
export interface AuraBoostStatus { can_boost: boolean; next_at: string | null; ultra: boolean; period_days: number }

/** Reads the signed-in person's boost limit from the server; reads again after a boost. */
export function useAuraBoostStatus(enabled = true) {
  const [status, setStatus] = useState<AuraBoostStatus | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const again = () => setTick((t) => t + 1);
    window.addEventListener(AURA_REFRESH_EVENT, again);
    return () => window.removeEventListener(AURA_REFRESH_EVENT, again);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let dead = false;
    void (supabase.rpc as any)("aura_boost_status").then(({ data, error }: { data: AuraBoostStatus | null; error: unknown }) => {
      if (!dead && !error && data) setStatus(data);
    });
    return () => { dead = true; };
  }, [enabled, tick]);
  return status;
}

/** "Fri 30 Dec, 9:42 AM" in the person's own time zone. */
export const formatNextBoost = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The plan's rule in words. */
export const boostRule = (s: AuraBoostStatus) => (s.ultra ? "Ultra: one Aura boost a week." : "One Aura boost a month. Ultra members can boost every week.");

/**
 * Boost Aura: buy Aura points with Prime Coins. Packs and prices live on the server (aura_packs) and are charged there
 * (buy_aura_pack), so this dialog only lists them.
 */
const BoostAuraDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) => {
  const navigate = useNavigate();
  const [packs, setPacks] = useState<AuraPack[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [buying, setBuying] = useState<string | null>(null);
  const status = useAuraBoostStatus(open);
  const locked = !!status && !status.can_boost;

  useEffect(() => {
    if (!open || isPlayBuild()) return;
    let dead = false;
    setFailed(false);
    void (supabase.from as any)("aura_packs").select("id, name, points, price_kes").eq("active", true).order("sort")
      .then(({ data, error }: { data: AuraPack[] | null; error: unknown }) => {
        if (dead) return;
        if (error) { setFailed(true); setPacks([]); return; }
        setPacks((data ?? []).map((p) => ({ ...p, points: Number(p.points), price_kes: Number(p.price_kes) })));
      });
    return () => { dead = true; };
  }, [open]);

  const buy = async (pack: AuraPack) => {
    setBuying(pack.id);
    const { error } = await (supabase.rpc as any)("buy_aura_pack", { _pack: pack.id });
    setBuying(null);
    if (error) {
      if (/boost limit/i.test(error.message ?? "")) {
        window.dispatchEvent(new Event(AURA_REFRESH_EVENT));
        toast.error("You've used your Aura boost for now. Check when your next one opens.");
        return;
      }
      const low = /balance|top up/i.test(error.message ?? "");
      toast.error(low ? "Not enough coins for this pack. Top up your wallet first." : error.message || "Couldn't buy this pack", low ? { action: { label: "Top up", onClick: () => navigate("/wallet") } } : undefined);
      return;
    }
    toast.success(`+${pack.points.toLocaleString()} Aura added`);
    window.dispatchEvent(new Event("wallet:refresh"));
    window.dispatchEvent(new Event(AURA_REFRESH_EVENT));
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" /> Boost Aura</DialogTitle>
        <p className="text-sm text-muted-foreground">Add Aura points to climb the Aura rank and reach the next glow level. Paid from your wallet.</p>
        {status && (
          <div className={`rounded-xl px-3 py-2 text-xs ${locked ? "bg-primary/15 text-foreground" : "bg-secondary/60 text-muted-foreground"}`}>
            {locked && status.next_at
              ? <p className="font-semibold">Your next Aura boost opens {formatNextBoost(status.next_at)}.</p>
              : <p className="font-semibold text-foreground">You can boost now.</p>}
            <p className="mt-0.5">{boostRule(status)}</p>
          </div>
        )}
        <div className="space-y-2">
          {packs === null && <p className="py-6 text-center text-sm text-muted-foreground">Loading packs…</p>}
          {packs !== null && packs.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{failed ? "Couldn't load Aura packs. Try again in a moment." : "No Aura packs on sale right now."}</p>}
          {packs?.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl bg-secondary/60 p-3">
              <div className="min-w-0">
                <p className="font-semibold text-primary">{p.name}</p>
                <p className="text-xs text-muted-foreground">+{p.points.toLocaleString()} Aura · {formatCoins(p.price_kes)}</p>
              </div>
              <Button disabled={buying !== null || locked || !status} onClick={() => void buy(p)}>{buying === p.id ? "Buying…" : `${p.price_kes.toLocaleString()} KES`}</Button>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">Bought Aura counts toward your Aura level, rank and the leaderboard. It can't be refunded or moved to another account.</p>
      </DialogContent>
    </Dialog>
  );
};
export default BoostAuraDialog;
