import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { TIERS, usePremium, type TierId } from "@/lib/premium";
import { openExternalUrl } from "@/utils/openExternalUrl";
import { billingAvailable, MANAGE_URL, periodWords, PlayBilling, productId, restorePurchases, verifyPurchase, type PlayProduct } from "./playBilling";

/** Perks that exist in the Play copy: boosts and crush reveals are paid features it leaves out. */
const playPerks = (perks: string[]) => perks.filter(p => !/boost|crush/i.test(p));

const PlayPremiumPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const perks = usePremium();
  const [products, setProducts] = useState<PlayProduct[] | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!billingAvailable()) { setProducts([]); return; }
    try { setProducts((await PlayBilling.products({ ids: TIERS.map(t => productId(t.id)) })).products); }
    catch { setProducts([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // A payment finished while the app was closed is picked up here.
  useEffect(() => {
    if (!user || !billingAvailable()) return;
    void restorePurchases().then(n => { if (n) perks.refresh(); }).catch(() => undefined);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const subscribe = async (tier: TierId) => {
    if (!user || busy) return;
    setBusy(tier);
    try {
      // Changing plan replaces the old one, so nobody pays for two.
      const { purchases: current } = await PlayBilling.owned();
      const result = await PlayBilling.buy({ id: productId(tier), accountId: user.id, replaceToken: current.find(p => !p.pending)?.token });
      if (result.cancelled) return;
      const bought = result.purchases?.[0];
      if (!bought || bought.pending) { toast.message("Your payment is still processing. Premium starts when Google confirms it."); return; }
      await verifyPurchase(bought.token);
      await perks.refresh();
      toast.success("You're on Premium");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The payment didn't go through");
    } finally { setBusy(""); }
  };

  const restore = async () => {
    setBusy("restore");
    try {
      const n = await restorePurchases();
      await perks.refresh();
      toast.message(n ? "Your subscription is restored" : "No active Google Play subscription was found");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't restore"); }
    finally { setBusy(""); }
  };

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="flex-1 text-base font-semibold text-foreground">Primegram Premium</h1>
      </div>
      <div className="mx-auto max-w-md space-y-4 p-4">
        <p className="text-sm text-muted-foreground">Premium is optional. Primegram X works without it. Your tick appears after an <Link to="/get-verified" className="underline">ID check</Link>.</p>
        {products === null && <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>}
        {products?.length === 0 && <p className="rounded-2xl border border-border/40 bg-card/40 p-3 text-sm text-muted-foreground">Subscriptions aren&apos;t open yet.</p>}
        {TIERS.map(t => {
          const product = products?.find(p => p.id === productId(t.id));
          if (!product) return null;
          const mine = perks.tier === t.id;
          return (
            <section key={t.id} className="space-y-2 rounded-2xl border border-border/40 bg-card/40 p-4">
              <h2 className="font-semibold text-foreground">{t.name}</h2>
              <p className="text-lg font-bold text-foreground">{product.price} <span className="text-sm font-normal text-muted-foreground">{periodWords(product.period)}</span></p>
              <ul className="space-y-1">{playPerks(t.perks).map(p => <li key={p} className="flex gap-2 text-sm text-muted-foreground"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{p}</li>)}</ul>
              <p className="text-xs text-muted-foreground">Renews automatically at {product.price} {periodWords(product.period)} until you cancel in Google Play. You keep Premium until the paid period ends.</p>
              <button disabled={!!busy || mine} onClick={() => void subscribe(t.id)} className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                {mine ? "Your plan" : busy === t.id ? "Opening…" : `Subscribe for ${product.price} ${periodWords(product.period)}`}
              </button>
            </section>
          );
        })}
        <button onClick={() => void openExternalUrl(MANAGE_URL)} className="w-full rounded-xl bg-secondary px-4 py-3 text-sm font-semibold text-foreground">Manage or cancel subscription</button>
        {billingAvailable() && <button disabled={!!busy} onClick={() => void restore()} className="w-full text-sm text-muted-foreground underline">Restore my subscription</button>}
        <p className="text-center text-xs text-muted-foreground"><Link to="/terms" className="underline">Terms</Link> · <Link to="/privacy" className="underline">Privacy</Link></p>
      </div>
    </div>
  );
};

export default PlayPremiumPage;
