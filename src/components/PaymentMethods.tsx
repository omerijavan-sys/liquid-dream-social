import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Loader2, Plus, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { billing, paystackCheckout } from "@/lib/paystackCheckout";
import { COIN_KES } from "@/lib/coins";

export type SavedCard = { id: string; brand: string | null; last4: string | null; exp_month: string | null; exp_year: string | null; bank: string | null; is_default: boolean };
export type Billing = { tier: string; status: string; next_payment_at: string | null; card_last4: string | null };

/** Cards saved at Paystack for this account (only the display details reach the app). */
export const useCards = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["payment-cards", user?.id],
    enabled: !!user?.id,
    queryFn: async (): Promise<SavedCard[]> => {
      const { data } = await supabase.from("payment_cards" as never)
        .select("id, brand, last4, exp_month, exp_year, bank, is_default")
        .eq("user_id", user!.id).order("is_default", { ascending: false }).order("created_at", { ascending: false });
      return (data as SavedCard[] | null) ?? [];
    },
  });
  return { cards: q.data ?? [], loading: q.isLoading, refresh: () => qc.invalidateQueries({ queryKey: ["payment-cards", user?.id] }) };
};

/** The card subscription that renews Premium every month, if there is one. */
export const useBilling = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["premium-billing", user?.id],
    enabled: !!user?.id,
    queryFn: async (): Promise<Billing | null> => {
      const { data } = await supabase.from("premium_billing" as never).select("tier, status, next_payment_at, card_last4").eq("user_id", user!.id).maybeSingle();
      return (data as Billing | null) ?? null;
    },
  });
  return { billing: q.data ?? null, refresh: () => qc.invalidateQueries({ queryKey: ["premium-billing", user?.id] }) };
};

export const cardLabel = (c: Pick<SavedCard, "brand" | "last4">) => `${(c.brand || "Card").replace(/^\w/, (x) => x.toUpperCase())} •••• ${c.last4 ?? "····"}`;

/** Wallet section: saved cards. Adding a card buys 1 Prime Coin (50 KES) so Paystack can confirm it. */
const PaymentMethods = ({ onChange }: { onChange?: () => void }) => {
  const { cards, loading, refresh } = useCards();
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); toast.success(ok); await refresh(); onChange?.(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Something went wrong"); }
    finally { setBusy(null); }
  };

  const add = () => run("add", () => paystackCheckout({ payment_type: "topup", amount_kes: COIN_KES, method: "card", add_card: true }), "Card added · 1 Prime Coin credited");

  return (
    <div className="space-y-2">
      {loading && <div className="flex justify-center py-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>}
      {!loading && cards.length === 0 && <p className="text-xs text-muted-foreground">No saved cards yet. Add one to pay for Premium automatically every month.</p>}
      {cards.map((c) => (
        <div key={c.id} className="flex items-center gap-3 rounded-xl bg-secondary/40 p-3">
          <CreditCard className="h-5 w-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{cardLabel(c)}{c.is_default && <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] text-primary">Default</span>}</p>
            <p className="truncate text-[11px] text-muted-foreground">{[c.bank, c.exp_month && c.exp_year ? `Expires ${c.exp_month}/${String(c.exp_year).slice(-2)}` : null].filter(Boolean).join(" · ")}</p>
          </div>
          {!c.is_default && (
            <button aria-label="Make default" disabled={!!busy} onClick={() => void run(c.id + "d", () => billing("set_default", { card_id: c.id }), "Default card updated")}
              className="rounded-full p-2 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50">
              {busy === c.id + "d" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Star className="h-4 w-4" />}
            </button>
          )}
          <button aria-label="Remove card" disabled={!!busy}
            onClick={() => { if (confirm(`Remove ${cardLabel(c)}? Premium paid with this card won't renew.`)) void run(c.id, () => billing("remove_card", { card_id: c.id }), "Card removed"); }}
            className="rounded-full p-2 text-muted-foreground hover:bg-destructive/15 hover:text-destructive disabled:opacity-50">
            {busy === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          </button>
        </div>
      ))}
      <button disabled={!!busy} onClick={() => void add()}
        className="depth-press flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-primary/50 py-2.5 text-sm font-semibold text-primary disabled:opacity-60">
        {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add a debit or credit card
      </button>
      <p className="text-[11px] text-muted-foreground">Adding a card charges {COIN_KES} KES, which you get back as 1 Prime Coin. Cards are kept by Paystack; Primegram only sees the last 4 digits.</p>
    </div>
  );
};

export default PaymentMethods;
