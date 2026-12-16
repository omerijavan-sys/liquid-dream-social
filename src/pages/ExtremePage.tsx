import { mediaStorage } from "@/lib/mediaStorage";
import { requestPin } from "@/components/WalletPin";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, CreditCard, Smartphone, Shuffle, BadgeCheck, Check, Coins, Heart, Store, Target, Music2, Lock, Bot, Globe, Loader2, Search, X, Play, Pause, Upload, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { rpc } from "@/features/shared/ui";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TIP_MIN } from "@/lib/extreme";
import { TIERS, ICONS_PLAN, tierById, planPrice, planName, isActive, usePremium, type PlanId } from "@/lib/premium";
import { COIN_KES, toCoins } from "@/lib/coins";
import { billing, paystackCheckout } from "@/lib/paystackCheckout";
import { useLinkedAccounts } from "@/lib/linkedAccounts";
import { useCards, useBilling, cardLabel } from "@/components/PaymentMethods";
import TipAndSubscribeModal from "@/components/TipAndSubscribeModal";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TickIcon } from "@/components/VerifiedBadge";
import CreatorTipButton from "@/components/CreatorTipButton";
import MatchTab from "@/components/MatchTab";
import PremiumStudio from "@/components/PremiumStudio";
import { getGlobalTrendingMusic, searchGlobalMusic, type GlobalMusicTrack } from "@/services/GlobalMusicService";

const card = "rounded-2xl border border-amber-300/20 bg-[#0b0c0f]/75 p-4 shadow-[0_10px_30px_rgba(0,0,0,.24)] backdrop-blur-xl";
const err = (e: any) => toast.error(e?.message || "Something went wrong");

type Profile = { user_id: string; username: string | null; display_name: string | null; avatar_url: string | null };

const useBalance = () => {
  const [bal, setBal] = useState<number | null>(null);
  const refresh = async () => { const { data } = await supabase.rpc("wallet_my_balance"); setBal(Number(data ?? 0)); };
  useEffect(() => { refresh(); }, []);
  return { bal, refresh };
};

const PeoplePicker = ({ onPick, label }: { onPick: (p: Profile) => void; label: string }) => {
  const [q, setQ] = useState(""); const [res, setRes] = useState<Profile[]>([]);
  const { user } = useAuth();
  useEffect(() => {
    if (q.trim().length < 2) { setRes([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase.from("profiles").select("user_id,username,display_name,avatar_url")
        .ilike("username", `%${q.trim()}%`).neq("user_id", user?.id ?? "").limit(6);
      setRes(data ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q, user?.id]);
  return (
    <div className="space-y-2">
      <Input placeholder={label} value={q} onChange={(e) => setQ(e.target.value)} />
      {res.map((p) => (
        <button key={p.user_id} onClick={() => { onPick(p); setQ(""); }} className="w-full flex items-center gap-3 rounded-xl bg-secondary/60 p-2 text-left hover:bg-secondary">
          <img src={p.avatar_url || "/favicon.png"} className="w-8 h-8 rounded-full object-cover" alt="" />
          <span className="text-sm">@{p.username}</span>
        </button>
      ))}
    </div>
  );
};

type PayWay = { kind: "saved"; cardId: string } | { kind: "card" } | { kind: "mpesa" } | { kind: "coins" };

/** Card and M-Pesa for linked accounts need the updated payment functions; until they are live, linked accounts pay with coins. */
const LINKED_PAYSTACK = false;

/** Checkout sheet for one plan: saved card or new card (renews monthly), M-Pesa or Prime Coins (one month). */
const PlanCheckout = ({ plan, onClose, balance, onPaid }: { plan: PlanId | null; onClose: () => void; balance: number | null; onPaid: () => void }) => {
  const { cards } = useCards();
  const { user } = useAuth();
  // Premium can also be bought for accounts linked to this one (Accounts Center), one month each.
  const { accounts: linked } = useLinkedAccounts(!!plan);
  const [forIds, setForIds] = useState<string[]>([]);
  useEffect(() => { if (plan && user) setForIds([user.id]); }, [plan, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const onlyMe = forIds.length <= 1 && (!forIds.length || forIds[0] === user?.id);
  const toggleFor = (id: string) => setForIds(cur => cur.includes(id) ? (cur.length > 1 ? cur.filter(x => x !== id) : cur) : [...cur, id]);
  const [way, setWay] = useState<PayWay>({ kind: "mpesa" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!plan) return;
    const d = cards.find(c => c.is_default) ?? cards[0];
    setWay(d ? { kind: "saved", cardId: d.id } : { kind: "card" });
  }, [plan, cards]);
  // Saved-card plans renew monthly for you only; for other accounts pay once.
  useEffect(() => { if (!onlyMe && (way.kind === "saved" || !LINKED_PAYSTACK)) setWay(LINKED_PAYSTACK ? { kind: "card" } : { kind: "coins" }); }, [onlyMe]); // eslint-disable-line react-hooks/exhaustive-deps
  const cardOk = onlyMe || LINKED_PAYSTACK;
  if (!plan) return null;
  const seats = Math.max(1, forIds.length);
  const price = planPrice(plan) * seats;
  const coins = price / COIN_KES;
  const tier = tierById(plan);
  const pay = async () => {
    setBusy(true);
    try {
      if (way.kind === "coins") {
        if (balance !== null && balance < price) throw new Error(`You need ${coins.toLocaleString()} Prime Coins. Buy coins in your wallet first.`);
        if (!(await requestPin())) return;
        const { data, error } = onlyMe
          ? await supabase.rpc("prime_subscribe", { _tier: plan })
          : await supabase.rpc("prime_subscribe_many", { _tier: plan, _for: forIds });
        if (error) throw error;
        toast.success(onlyMe ? `${planName(plan)} active until ${new Date(String(data)).toLocaleDateString()}` : `${planName(plan)} is on for ${seats === 1 ? "your linked account" : `${seats} accounts`}`);
      } else if (way.kind === "saved") {
        await billing("subscribe_saved_card", { tier: plan, card_id: way.cardId });
        toast.success(`Charging your card… ${planName(plan)} unlocks in a moment and renews monthly`);
        await new Promise(r => setTimeout(r, 4000));
      } else {
        await paystackCheckout({ payment_type: "premium", tier: plan, method: way.kind, ...(onlyMe ? {} : { for_ids: forIds }) });
        toast.success(way.kind === "card" && onlyMe ? `${planName(plan)} is on · renews monthly on this card` : `${planName(plan)} is on for one month`);
      }
      onPaid();
      onClose();
    } catch (e) { err(e); } finally { setBusy(false); }
  };
  const opt = (active: boolean) => `flex w-full items-center gap-3 rounded-xl border p-3 text-left text-sm ${active ? "border-[#0866FF] bg-[#0866FF]/15" : "border-white/10 bg-white/5"}`;
  return (
    <Dialog open={!!plan} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="border-white/10 bg-[#0b0c0f]/95 text-white backdrop-blur-2xl">
        <DialogTitle className="flex items-center gap-2">{tier && <TickIcon color={tier.tick} className="h-6 w-6" />}{planName(plan)}</DialogTitle>
        <p className="text-2xl font-black">{price.toLocaleString()} KES<span className="text-sm font-semibold text-white/55">{seats > 1 ? ` · ${seats} accounts` : "/month"}</span></p>
        {linked.length > 0 && user && (
          <div>
            <p className="mb-1.5 text-xs font-semibold text-white/70">Who's it for</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Accounts to get Premium">
              {[{ user_id: user.id, username: "This account", avatar_url: null as string | null }, ...linked].map(a => {
                const on = forIds.includes(a.user_id);
                return (
                  <button key={a.user_id} type="button" aria-pressed={on} onClick={() => toggleFor(a.user_id)}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? "border-[#0866FF] bg-[#0866FF]/20" : "border-white/15 bg-white/5 text-white/70"}`}>
                    {a.avatar_url ? <img src={a.avatar_url} alt="" className="h-5 w-5 rounded-full object-cover" /> : null}
                    {a.user_id === user.id ? "This account" : `@${a.username ?? "linked"}`}
                    {on && <Check className="h-3.5 w-3.5" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="space-y-2">
          {onlyMe && cards.map(c => (
            <button key={c.id} className={opt(way.kind === "saved" && way.cardId === c.id)} onClick={() => setWay({ kind: "saved", cardId: c.id })}>
              <CreditCard className="h-4 w-4 shrink-0" /><span className="flex-1">{cardLabel(c)}</span><span className="text-[10px] text-white/55">Renews monthly</span>
            </button>
          ))}
          {cardOk && <button className={opt(way.kind === "card")} onClick={() => setWay({ kind: "card" })}>
            <CreditCard className="h-4 w-4 shrink-0" /><span className="flex-1">{cards.length && onlyMe ? "Another card" : "Debit or credit card"}</span><span className="text-[10px] text-white/55">{onlyMe ? "Renews monthly" : "One month"}</span>
          </button>}
          {cardOk && <button className={opt(way.kind === "mpesa")} onClick={() => setWay({ kind: "mpesa" })}>
            <Smartphone className="h-4 w-4 shrink-0" /><span className="flex-1">M-Pesa</span><span className="text-[10px] text-white/55">One month</span>
          </button>}
          {!cardOk && <p className="text-[11px] text-white/60">Paying for a linked account uses Prime Coins for now.</p>}
          <button className={opt(way.kind === "coins")} onClick={() => setWay({ kind: "coins" })}>
            <Coins className="h-4 w-4 shrink-0 text-amber-300" /><span className="flex-1">{coins.toLocaleString()} Prime Coins</span>
            <span className="text-[10px] text-white/55">You have {balance === null ? "…" : toCoins(balance).toLocaleString()}</span>
          </button>
        </div>
        <p className="text-[11px] text-white/50">Paid to Primegram's official Paystack and M-Pesa accounts. Card plans renew every month until you cancel; you keep Premium until the paid month ends.</p>
        <Button onClick={() => void pay()} disabled={busy} className="w-full rounded-full bg-[#0866FF] font-semibold text-white hover:bg-[#0756d6]">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : `Pay ${price.toLocaleString()} KES`}
        </Button>
      </DialogContent>
    </Dialog>
  );
};

/** Primegram Premium, modelled on Meta Verified: four tiers, each with its own tick, plus app icons on their own. */
const VerifiedTab = ({ balance, refresh }: { balance: number | null; refresh: () => void }) => {
  const perks = usePremium();
  const { billing: sub, refresh: refreshSub } = useBilling();
  const [plan, setPlan] = useState<PlanId | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const active = isActive(perks.premiumUntil) ? perks.tier : null;
  const level = (id: string) => TIERS.findIndex(t => t.id === id) + 1;
  const paid = () => { void perks.refresh(); void refreshSub(); refresh(); };
  const cancel = async () => {
    if (!confirm("Stop automatic renewal? You keep Premium until the end of the month you paid for.")) return;
    setCancelling(true);
    try { await billing("cancel"); toast.success("Auto-renew turned off"); void refreshSub(); } catch (e) { err(e); } finally { setCancelling(false); }
  };
  const iconsNote = isActive(perks.iconsUntil) ? `Active until ${new Date(perks.iconsUntil!).toLocaleDateString()}` : null;
  return (
    <div className="space-y-3">
      <div className="rounded-3xl border border-[#0866FF]/40 bg-gradient-to-b from-[#0866FF]/20 via-[#0b0c0f]/85 to-[#0b0c0f]/90 p-5">
        <div className="flex items-center gap-3">
          <TickIcon className="h-10 w-10" color={tierById(active)?.tick} />
          <div className="min-w-0">
            <p className="text-lg font-bold text-white">Primegram Premium</p>
            <p className="text-xs text-white/65">
              {active ? `${tierById(active)!.name} · active until ${new Date(perks.premiumUntil!).toLocaleDateString()}` : "A tick, protection and more reach for your account"}
            </p>
          </div>
        </div>
        {sub && sub.tier !== "icons" && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-black/35 p-3 text-xs text-white/75">
            <span>
              {sub.status === "active" ? `Renews ${sub.next_payment_at ? new Date(sub.next_payment_at).toLocaleDateString() : "monthly"} on card •••• ${sub.card_last4 ?? ""}`
                : sub.status === "past_due" ? `Payment failed on card •••• ${sub.card_last4 ?? ""}. Add or change a card to keep Premium.`
                : "Auto-renew is off"}
            </span>
            {sub.status !== "cancelled" && (
              <Button size="sm" variant="ghost" disabled={cancelling} onClick={() => void cancel()} className="h-7 shrink-0 rounded-full text-xs text-red-300 hover:bg-red-500/10 hover:text-red-200">
                {cancelling ? <Loader2 className="h-3 w-3 animate-spin" /> : "Cancel"}
              </Button>
            )}
          </div>
        )}
      </div>

      <PremiumStudio />

      {TIERS.map(t => {
        const mine = active === t.id;
        const lower = active ? level(t.id) < level(active) : false;
        return (
          <div key={t.id} className={`rounded-2xl border p-4 ${mine ? "border-white/40 bg-white/[0.07]" : "border-white/10 bg-[#0b0c0f]/75"}`} style={{ boxShadow: mine ? `0 0 24px ${t.tick}33` : undefined }}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <TickIcon color={t.tick} className={`h-8 w-8 ${t.id === "ultra" ? "drop-shadow-[0_0_4px_rgba(255,255,255,0.55)]" : ""}`} />
                <div>
                  <p className="font-bold text-white">{t.name} <span className="text-xs font-medium text-white/50">· {t.tickName}</span></p>
                  <p className="text-[11px] text-white/55">{t.tagline}</p>
                </div>
              </div>
              <p className="shrink-0 text-right text-base font-black text-white">{t.price.toLocaleString()}<span className="block text-[10px] font-semibold text-white/50">KES/month</span></p>
            </div>
            <ul className="mt-3 space-y-1.5">
              {t.perks.map(p => <li key={p} className="flex items-start gap-2 text-xs text-white/80"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: t.id === "ultra" ? "#fff" : t.tick }} />{p}</li>)}
            </ul>
            <Button onClick={() => setPlan(t.id)} disabled={lower} variant={mine ? "secondary" : "default"}
              className="mt-3 h-9 w-full rounded-full font-semibold"
              style={mine || lower ? undefined : { background: t.id === "ultra" ? "#000" : t.tick, color: "#fff", border: t.id === "ultra" ? "1px solid rgba(255,255,255,.35)" : undefined }}>
              {mine ? "Add another month" : lower ? "Included in your plan" : active ? `Upgrade to ${t.name}` : `Get ${t.name}`}
            </Button>
          </div>
        );
      })}

      <div className={`${card} flex items-center justify-between gap-3`}>
        <div className="flex items-center gap-3">
          <img src="/icons/xblue.png" alt="" className="h-11 w-11 rounded-xl" />
          <div>
            <p className="font-bold text-white">{ICONS_PLAN.name} only</p>
            <p className="text-xs text-white/60">{iconsNote ?? (perks.premium ? "Included with your Premium" : "Every custom home-screen icon, without a tick")}</p>
          </div>
        </div>
        <Button variant="outline" onClick={() => setPlan("icons")} disabled={perks.premium} className="shrink-0 rounded-full border-amber-200/35 bg-black/35 text-xs text-amber-100 hover:bg-amber-200/10 hover:text-white">
          {ICONS_PLAN.price} KES/mo
        </Button>
      </div>

      <div className={card}>
        <p className="mb-1 text-sm font-bold text-white">Given by Primegram</p>
        <p className="text-xs text-white/60">Primegram's team can also give any tick to the accounts it fits. The Official badge is only given, never sold.</p>
      </div>

      <PlanCheckout plan={plan} onClose={() => setPlan(null)} balance={balance} onPaid={paid} />
    </div>
  );
};

/** Tips are paid by M-Pesa or card and settle straight to the creator. */
const TipTab = () => {
  const [to, setTo] = useState<Profile | null>(null);
  return (
    <div className={`${card} space-y-3`}>
      {to ? <p>Tipping <b className="text-primary">@{to.username}</b> <button className="text-xs underline ml-2" onClick={() => setTo(null)}>change</button></p> : <PeoplePicker label="Search a creator" onPick={setTo} />}
      <TipAndSubscribeModal open={!!to} onOpenChange={o => { if (!o) setTo(null); }} mode="tip" creatorId={to?.user_id} creatorName={to?.username ?? "creator"} />
      <p className="text-xs text-muted-foreground">Smallest tip is {TIP_MIN} KES. The creator gets 45 of every 50 KES straight to their M-Pesa or bank; Primegram keeps 5.</p>
    </div>
  );
};

const CrushTab = ({ refresh }: { refresh: () => void }) => {
  const [list, setList] = useState<any[]>([]);
  const load = () => supabase.rpc("my_crushes").then(({ data }) => setList(data ?? []));
  useEffect(() => { load(); }, []);
  const send = async (p: Profile) => { const { error } = await supabase.from("crushes").insert({ target_id: p.user_id } as any); if (error) return toast.error(error.code === "23505" ? "You already dropped a crush on them" : error.message); toast.success(`Anonymous crush sent to @${p.username} 💘`); };
  const reveal = async (id: string) => { const { data, error } = await supabase.rpc("crush_reveal", { _crush_id: id }); if (error) return err(error); toast.success(`It's @${data}!`); load(); refresh(); };
  return (
    <Tabs defaultValue="matches" className="space-y-4">
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="matches">Vibe Match</TabsTrigger>
        <TabsTrigger value="crushes">Secret Crushes</TabsTrigger>
      </TabsList>
      <TabsContent value="matches"><MatchTab /></TabsContent>
      <TabsContent value="crushes">
        <div className="space-y-4">
          <div className={card}><p className="font-bold mb-2">Drop a crush (free)</p><PeoplePicker label="Who's your crush?" onPick={send} /></div>
          <div className={card}>
            <p className="font-bold mb-2">{list.length} people crush on you</p>
            {list.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-2 border-b border-border/50 last:border-0">
                {c.revealed ? <span>💘 @{c.sender_username}</span> : <span className="flex items-center gap-1 text-muted-foreground"><Lock className="w-4 h-4" />Secret admirer</span>}
                {!c.revealed && <Button size="sm" onClick={() => reveal(c.id)}>Reveal · 30 KES</Button>}
              </div>
            ))}
          </div>
        </div>
      </TabsContent>
    </Tabs>
  );
};

const GarageTab = () => {
  const { user } = useAuth(); const navigate = useNavigate();
  const [items, setItems] = useState<any[]>([]); const [tier, setTier] = useState<string | null>(null);
  const [f, setF] = useState({ title: "", price: "", category: "kicks", description: "" });
  const load = () => supabase.from("market_listings").select("*").order("created_at", { ascending: false }).limit(50).then(({ data }) => setItems(data ?? []));
  useEffect(() => { load(); if (user) supabase.rpc("prime_tier", { _user_id: user.id }).then(({ data }) => setTier((data as string) ?? null)); }, [user]);
  const post = async () => {
    const { error } = await supabase.from("market_listings").insert({ title: f.title.trim(), price: Number(f.price), category: f.category, description: f.description.trim() || null } as any);
    if (error) return err(error); setF({ title: "", price: "", category: "kicks", description: "" }); toast.success("Listed in the Garage"); load();
  };
  const dm = (sellerId: string) => { if (!tier) return toast.error("Get Primegram Premium to message sellers"); navigate(`/messages?to=${sellerId}`); };
  return (
    <div className="space-y-4">
      <div className={`${card} space-y-2`}>
        <p className="font-bold">Sell something</p>
        <Input placeholder="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <div className="flex gap-2">
          <Input placeholder="Price KES" type="number" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
          <select className="rounded-md bg-background border border-input px-2 text-sm" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            {["kicks", "tech", "wheels", "thrift", "other"].map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <Input placeholder="Description (optional)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <Button disabled={f.title.trim().length < 2 || !f.price} onClick={post}>List item</Button>
      </div>
      {items.map((i) => (
        <div key={i.id} className={`${card} flex items-center justify-between gap-3`}>
          <div className="min-w-0"><p className="font-semibold truncate">{i.title}</p><p className="text-xs text-muted-foreground capitalize">{i.category} · {Number(i.price).toLocaleString()} KES</p></div>
          {i.seller_id === user?.id
            ? <Button size="sm" variant="secondary" onClick={async () => { await supabase.from("market_listings").delete().eq("id", i.id); load(); }}>Remove</Button>
            : <Button size="sm" onClick={() => dm(i.seller_id)}>{tier ? "DM seller" : <><Lock className="w-3 h-3 mr-1" />Premium only</>}</Button>}
        </div>
      ))}
    </div>
  );
};

const BountyTab = ({ refresh }: { refresh: () => void }) => {
  const { user } = useAuth(); const [amt, setAmt] = useState("500"); const [list, setList] = useState<any[]>([]);
  const load = () => supabase.from("bounties").select("*").eq("active", true).order("created_at", { ascending: false }).limit(20).then(({ data }) => setList(data ?? []));
  useEffect(() => { load(); }, []);
  const create = async () => { const { error } = await supabase.rpc("bounty_create", { _deposit: Number(amt) }); if (error) return err(error); toast.success("Bounty funded — new followers get paid"); load(); refresh(); };
  return (
    <div className="space-y-4">
      <div className={`${card} space-y-2`}>
        <p className="font-bold">Fund a follower bounty</p>
        <p className="text-sm text-muted-foreground">Your deposit is held in escrow. Each new follower earns 9 KES, Primegram keeps 1 KES (10%).</p>
        <div className="flex gap-2"><Input type="number" value={amt} onChange={(e) => setAmt(e.target.value)} /><Button onClick={create}>Deposit</Button></div>
      </div>
      {list.map((b) => (
        <div key={b.id} className={card}>
          <p className="font-semibold">{b.creator_id === user?.id ? "Your bounty" : "Follow & earn 9 KES"}</p>
          <p className="text-xs text-muted-foreground">{Number(b.remaining).toLocaleString()} KES left · {b.followers_paid} followers paid</p>
        </div>
      ))}
    </div>
  );
};

interface UploadedTrack { id: string; user_id: string; title: string; artist: string | null; audio_url: string; cover_url: string | null; duration: number | null; plays: number; created_at: string; allow_studio?: boolean }

/** The uploader's say on whether Aurora Studio offers a song. */
const StudioChoice = ({ checked, onChange }: { checked: boolean; onChange: (allow: boolean) => void }) => (
  <label className="flex cursor-pointer items-start gap-2 text-xs text-muted-foreground">
    <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-amber-400" />
    <span><span className="font-semibold text-foreground">Let people use this in Aurora Studio videos.</span> Your username is shown with it.</span>
  </label>
);

const SoundsTab = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<UploadedTrack[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [showUpload, setShowUpload] = useState(false);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [allowStudio, setAllowStudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  const load = async () => {
    setLoading(true);
    let q = supabase.from("music_tracks" as never).select("*").order("created_at", { ascending: false }).limit(60);
    if (query.trim().length >= 2) q = q.or(`title.ilike.%${query.trim()}%,artist.ilike.%${query.trim()}%`);
    const { data } = await q;
    const rows = (data ?? []) as UploadedTrack[];
    setTracks(rows);
    const ids = [...new Set(rows.map(r => r.user_id))];
    if (ids.length) {
      const { data: profs } = await supabase.from("profiles").select("user_id, username, display_name").in("user_id", ids);
      setNames(Object.fromEntries((profs ?? []).map(p => [p.user_id, p.display_name || p.username || "Creator"])));
    }
    setLoading(false);
  };
  useEffect(() => { const t = setTimeout(() => { void load(); }, query ? 300 : 0); return () => clearTimeout(t); }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  const readDuration = (f: File) => new Promise<number | null>((resolve) => {
    const a = new Audio(); a.preload = "metadata"; a.src = URL.createObjectURL(f);
    a.onloadedmetadata = () => { resolve(Number.isFinite(a.duration) ? Math.round(a.duration) : null); URL.revokeObjectURL(a.src); };
    a.onerror = () => resolve(null);
  });

  const upload = async () => {
    if (!user) { toast.error("Sign in to upload music"); return; }
    if (!file || !title.trim()) { toast.error("Add a title and choose an audio file"); return; }
    if (!file.type.startsWith("audio/")) { toast.error("Choose an audio file (mp3, m4a, wav…)"); return; }
    if (file.size > 25 * 1024 * 1024) { toast.error("Audio must be under 25 MB"); return; }
    setUploading(true);
    try {
      const base = `${user.id}/music/${Date.now()}`;
      const ext = (file.name.split(".").pop() || "mp3").toLowerCase().replace(/[^a-z0-9]/g, "");
      const { error: upErr } = await mediaStorage.upload(`${base}.${ext}`, file, { contentType: file.type, upsert: false });
      if (upErr) throw upErr;
      const audio_url = mediaStorage.getPublicUrl(`${base}.${ext}`).data.publicUrl;
      let cover_url: string | null = null;
      if (cover) {
        const cext = (cover.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
        const { error: cErr } = await mediaStorage.upload(`${base}_cover.${cext}`, cover, { contentType: cover.type });
        if (!cErr) cover_url = mediaStorage.getPublicUrl(`${base}_cover.${cext}`).data.publicUrl;
      }
      const duration = await readDuration(file);
      const { error } = await supabase.from("music_tracks" as never).insert({ user_id: user.id, title: title.trim(), artist: artist.trim() || null, audio_url, cover_url, duration, ...(allowStudio ? { allow_studio: true } : {}) } as never);
      if (error) throw error;
      toast.success("Your track is live 🎶");
      setTitle(""); setArtist(""); setFile(null); setCover(null); setAllowStudio(false); setShowUpload(false);
      void load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally { setUploading(false); }
  };

  const remove = async (t: UploadedTrack) => {
    if (!window.confirm(`Delete "${t.title}"?`)) return;
    const { error } = await supabase.from("music_tracks" as never).delete().eq("id", t.id);
    if (error) { toast.error(error.message); return; }
    setTracks(prev => prev.filter(x => x.id !== t.id));
  };

  const share = async (t: UploadedTrack, allow: boolean) => {
    const { error } = await rpc("music_allow_studio", { _id: t.id, _allow: allow });
    if (error) { toast.error(error.message); return; }
    setTracks(prev => prev.map(x => x.id === t.id ? { ...x, allow_studio: allow } : x));
    toast.success(allow ? "People can now use it in Aurora Studio" : "Removed from Aurora Studio");
  };

  const preview = async (t: UploadedTrack) => {
    const audio = audioRef.current; if (!audio) return;
    if (previewingId === t.id) { audio.pause(); setPreviewingId(null); return; }
    audio.pause(); audio.src = t.audio_url; audio.load();
    try { await audio.play(); setPreviewingId(t.id); void supabase.rpc("music_play" as never, { _id: t.id } as never); }
    catch (e) { setPreviewingId(null); toast.error(e instanceof Error ? e.message : "This track could not be played."); }
  };

  const pickSound = (t: UploadedTrack) => {
    audioRef.current?.pause(); setPreviewingId(null);
    navigate("/create", { state: { track: { title: t.title, artist: t.artist || names[t.user_id] || "", artUrl: t.cover_url, streamUrl: t.audio_url } } });
  };

  return (
    <div className="space-y-3">
      <audio ref={audioRef} hidden onEnded={() => setPreviewingId(null)} onError={() => { setPreviewingId(null); toast.error("This track could not be played."); }} />
      <div className={`${card} space-y-3`}>
        <div className="flex items-center gap-2">
          <Music2 className="h-5 w-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="font-bold">Community Sounds</p>
            <p className="text-xs text-muted-foreground">Music uploaded by Primegram creators. Upload your own, and fans can tip you. Only upload music you own or have the rights to.</p>
          </div>
          <Button size="sm" onClick={() => setShowUpload(v => !v)}><Upload className="mr-1 h-4 w-4" />Upload</Button>
        </div>
        {showUpload && (
          <div className="space-y-2 rounded-2xl border border-border bg-secondary/30 p-3">
            <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Track title" maxLength={120} />
            <Input value={artist} onChange={e => setArtist(e.target.value)} placeholder="Artist name (optional)" maxLength={80} />
            <label className="block text-xs text-muted-foreground">Audio file (mp3, m4a, wav — max 25 MB)
              <input type="file" accept="audio/*" onChange={e => setFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-xs" />
            </label>
            <label className="block text-xs text-muted-foreground">Cover image (optional)
              <input type="file" accept="image/*" onChange={e => setCover(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-xs" />
            </label>
            <StudioChoice checked={allowStudio} onChange={setAllowStudio} />
            <Button className="w-full" disabled={uploading} onClick={() => void upload()}>{uploading ? "Uploading…" : "Publish track"}</Button>
          </div>
        )}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />
          <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search community tracks or artists" className="pl-9 pr-10" />
          {query && <button onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2"><X className="h-4 w-4 text-muted-foreground" /></button>}
        </div>
      </div>
      {loading ? (
        <div className={`${card} flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground`}><Loader2 className="h-4 w-4 animate-spin" />Loading sounds…</div>
      ) : tracks.length === 0 ? (
        <div className={`${card} text-center text-sm text-muted-foreground`}>No tracks yet. Be the first to upload one!</div>
      ) : tracks.map((t) => (
        <div key={t.id} className={`${card} space-y-3`}><div className="flex items-center gap-3">
          {t.cover_url
            ? <img src={t.cover_url} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" loading="lazy" />
            : <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10"><Music2 className="h-5 w-5 text-primary" /></span>}
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{t.title}</p>
            <p className="truncate text-xs text-muted-foreground">{t.artist || names[t.user_id] || "Creator"} · by {names[t.user_id] || "Creator"} · {t.plays} plays</p>
          </div>
          <Button size="icon" variant="secondary" aria-label={`${previewingId === t.id ? "Stop" : "Play"} ${t.title}`} onClick={() => void preview(t)}>
            {previewingId === t.id ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </Button>
          {user?.id !== t.user_id && <CreatorTipButton creatorId={t.user_id} creatorName={names[t.user_id] || "creator"} trackId={t.id} compact />}
          <Button size="sm" onClick={() => pickSound(t)}>Use</Button>
          {user?.id === t.user_id && <Button size="icon" variant="ghost" aria-label="Delete track" onClick={() => void remove(t)}><Trash2 className="h-4 w-4" /></Button>}
        </div>
        {user?.id === t.user_id && t.allow_studio !== undefined && <StudioChoice checked={t.allow_studio} onChange={allow => void share(t, allow)} />}
        </div>
      ))}
    </div>
  );
};

const tabs = [
  { v: "random", l: "Random", i: Shuffle }, { v: "verified", l: "Premium", i: BadgeCheck }, { v: "tips", l: "Tips", i: Coins },
  { v: "crush", l: "Crush", i: Heart }, { v: "bots", l: "AI Bots", i: Bot },
  { v: "garage", l: "Garage", i: Store }, { v: "bounty", l: "Bounty", i: Target }, { v: "sounds", l: "Sounds", i: Music2 },
];

export default function ExtremePage() {
  const navigate = useNavigate(); const { bal, refresh } = useBalance();
  const requestedTab = new URLSearchParams(location.search).get("tab");
  const defaultTab = tabs.some(({ v }) => v === requestedTab) ? requestedTab! : "random";
  return (
    <div className="prime-extreme min-h-screen pb-28">
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-amber-200/20 bg-[#070809]/90 px-3 py-2.5 backdrop-blur-xl">
        <button onClick={() => navigate(-1)} aria-label="Back" className="text-amber-100"><ArrowLeft className="h-4 w-4" /></button>
        <h1 className="text-sm font-black tracking-wide text-amber-300">PRIME EXTREME</h1>
        <button onClick={() => navigate("/wallet")} className="ml-auto rounded-full border border-amber-200/50 bg-black/50 px-3 py-1 text-xs font-semibold text-amber-100 shadow-[0_0_12px_rgba(234,179,8,.18)]">{bal === null ? "…" : `${toCoins(bal).toLocaleString()} coins`}</button>
      </header>
      <Tabs defaultValue={defaultTab} className="px-2 pt-2">
        <TabsList className="prime-extreme-tabs flex h-auto w-full justify-start gap-1 overflow-x-auto bg-transparent p-0.5">
          {tabs.map(({ v, l, i: I }) => <TabsTrigger key={v} value={v} className="min-w-max flex-1 gap-1 rounded-full border border-amber-200/30 bg-black/45 px-3 py-1.5 text-[11px] text-white/80 data-[state=active]:border-amber-100/70 data-[state=active]:bg-amber-400 data-[state=active]:text-[#17120a] data-[state=active]:shadow-[0_0_14px_rgba(234,179,8,.36)]"><I className="h-3 w-3" />{l}</TabsTrigger>)}
        </TabsList>
        <div className="mt-4">
          <TabsContent value="random">
            <div className={`${card} space-y-3`}>
              <div className="flex items-center gap-2 font-bold"><Shuffle className="h-5 w-5 text-primary" /> Random video chat</div>
              <p className="text-sm text-muted-foreground">Meet new people instantly. Pick your interests, tap Next to skip, report or block anyone.</p>
              <Button className="w-full" onClick={() => navigate("/random")}>Start video chat</Button>
              <Button variant="secondary" className="w-full" onClick={() => navigate("/meet")}>Quick Meet (video or voice)</Button>
            </div>
          </TabsContent>
          <TabsContent value="verified"><VerifiedTab balance={bal} refresh={refresh} /></TabsContent>
          <TabsContent value="tips"><TipTab /></TabsContent>
          <TabsContent value="crush"><CrushTab refresh={refresh} /></TabsContent>
          <TabsContent value="bots">
            <div className={`${card} space-y-3`}>
              <div className="flex items-center gap-2 font-bold"><Bot className="h-5 w-5 text-primary" /> Chat with AI agents</div>
              <p className="text-sm text-muted-foreground">Choose a clearly labeled AI companion for creative ideas, study help, or friendly conversation.</p>
              <Button className="w-full" onClick={() => navigate("/bots")}>Explore AI bots</Button>
            </div>
          </TabsContent>
          <TabsContent value="garage"><GarageTab /></TabsContent>
          <TabsContent value="bounty"><BountyTab refresh={refresh} /></TabsContent>
          <TabsContent value="sounds"><SoundsTab /></TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
