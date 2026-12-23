import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Ban, BadgeCheck, Check, Crown, ExternalLink, Loader2, MinusCircle, Shield, Sparkles, Star, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useRoles } from "@/hooks/useRole";
import { isActive, TIERS } from "@/lib/premium";
import VerifiedBadge from "@/components/VerifiedBadge";
import {
  ADMIN_PROFILE_COLS, BADGE_OPTIONS, auraAdjustments, badgePatch, badgeValue, banUser, deductAura, isBanned, premiumPatch,
  setBlueTick, type AuraAdjustment, setFoundingCreator, unbanUser, updateProfileAsAdmin, type AdminProfile,
} from "@/features/admin/adminActions";

type Props = {
  userId: string;
  onClose: () => void;
  /** Called after any change, so a list behind the sheet can refresh. */
  onChanged?: () => void;
  /** Hide "Open in admin console" when the sheet is already opened from the console. */
  inConsole?: boolean;
};

const chip = (on: boolean) =>
  `flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
    on ? "border-primary bg-primary/20 text-foreground" : "border-border bg-secondary/50 text-muted-foreground hover:text-foreground"
  }`;

/**
 * Admin options for one person: opened by tapping them in the admin console's user grid, or from their
 * profile, post or reel in the app. Minor admins can give or remove the blue tick and ban or unban;
 * full admins also get badges, Premium plans, founding creator and Aura deductions.
 */
const AdminUserSheet = ({ userId, onClose, onChanged, inConsole }: Props) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin, isModerator } = useRoles();
  const [p, setP] = useState<AdminProfile | null>(null);
  const [banned, setBanned] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [aura, setAura] = useState<number | null>(null);
  const [adjustments, setAdjustments] = useState<AuraAdjustment[]>([]);
  const [deductPoints, setDeductPoints] = useState("");
  const [deductReason, setDeductReason] = useState("");

  const load = useCallback(async () => {
    const [{ data }, b] = await Promise.all([
      supabase.from("profiles").select(ADMIN_PROFILE_COLS).eq("user_id", userId).maybeSingle(),
      isBanned(userId),
    ]);
    setP(data as unknown as AdminProfile | null);
    setBanned(b);
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  // Aura and its deduction log: full admins only (the server refuses everyone else).
  const loadAura = useCallback(async () => {
    const [{ data }, list] = await Promise.all([
      (supabase.rpc as any)("aura_rank", { _user: userId }) as Promise<{ data: { aura: number }[] | null }>,
      auraAdjustments(userId),
    ]);
    setAura(Number(data?.[0]?.aura ?? 0));
    setAdjustments(list);
  }, [userId]);
  useEffect(() => { if (isAdmin) void loadAura(); }, [isAdmin, loadAura]);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); await load(); onChanged?.(); }
    catch (e) { toast.error(e instanceof Error ? e.message : (e as { message?: string })?.message ?? "That didn't work"); }
    finally { setBusy(false); }
  };

  if (!isModerator) return null;
  const handle = p?.username ? `@${p.username}` : "this user";
  const self = user?.id === userId;
  const founding = !!p?.founding_creator_until && new Date(p.founding_creator_until) > new Date();
  const premium = p && isActive(p.premium_until) ? p.premium_tier ?? "standard" : "";
  const label = "mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground";

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50" onClick={onClose}>
      <div role="dialog" aria-label={`Admin options for ${handle}`}
        className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-background p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm font-semibold text-foreground"><Shield className="h-4 w-4 text-red-400" />{isAdmin ? "Admin" : "Minor admin"}</span>
          <button type="button" onClick={onClose} aria-label="Close admin options"><X className="h-5 w-5 text-foreground" /></button>
        </div>
        {!p ? <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div> : (
          <div className="space-y-5">
            <div className="flex flex-col items-center gap-2 text-center">
              {p.avatar_url
                ? <img src={p.avatar_url} alt="" className="h-20 w-20 rounded-full object-cover" />
                : <span className="flex h-20 w-20 items-center justify-center rounded-full bg-secondary text-2xl font-semibold">{(p.display_name || p.username || "U")[0].toUpperCase()}</span>}
              <div>
                <p className="flex items-center justify-center gap-1 text-base font-semibold text-foreground">
                  {p.display_name || handle}
                  <VerifiedBadge isVerified={p.is_verified} isOfficial={p.is_official} badge={p.badge} premiumUntil={p.premium_until} premiumTier={p.premium_tier} />
                </p>
                {p.display_name && p.username && <p className="text-xs text-muted-foreground">{handle}</p>}
                <p className="mt-1 text-xs text-muted-foreground">
                  {premium ? `Premium ${premium} until ${new Date(p.premium_until!).toLocaleDateString()}` : "No Premium"}
                  {banned ? " · Banned" : ""}{founding ? " · Founding creator" : ""}
                </p>
              </div>
            </div>

            {/* Minor admins: the blue tick is the one thing they can grant. Admins get it in the badge list. */}
            {!isAdmin && !self && (
              <section>
                <p className={label}>Blue tick</p>
                <button type="button" disabled={busy}
                  onClick={() => {
                    if (p.is_verified && !window.confirm(`Remove the blue tick from ${handle}?`)) return;
                    void run(() => setBlueTick(userId, !p.is_verified), p.is_verified ? "Blue tick removed" : "Blue tick given");
                  }}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50 ${p.is_verified ? "bg-secondary text-foreground" : "bg-[#0866FF] text-white"}`}>
                  <BadgeCheck className="h-4 w-4" />{p.is_verified ? "Remove blue tick" : "Give blue tick"}
                </button>
              </section>
            )}

            {isAdmin && (
              <>
                <section>
                  <p className={label}>Badge</p>
                  <div className="grid grid-cols-2 gap-2">
                    {BADGE_OPTIONS.map(([v, l]) => {
                      const on = badgeValue(p) === v;
                      return (
                        <button key={v || "none"} type="button" disabled={busy || on} aria-pressed={on} className={chip(on)}
                          onClick={() => void run(() => updateProfileAsAdmin(userId, badgePatch(v)), v ? `${l} given` : "Badge removed")}>
                          {on && <Check className="h-3.5 w-3.5" />}{l}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section>
                  <p className={label}>Subscription (free for 30 days, comes with its badge)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={busy || !premium} aria-pressed={!premium} className={chip(!premium)}
                      onClick={() => {
                        if (!window.confirm(`Remove Premium and its badge from ${handle}?`)) return;
                        void run(() => updateProfileAsAdmin(userId, premiumPatch("", p.badge)), "Premium removed");
                      }}>
                      {!premium && <Check className="h-3.5 w-3.5" />}No Premium
                    </button>
                    {TIERS.map((t) => {
                      const on = premium === t.id;
                      return (
                        <button key={t.id} type="button" disabled={busy} aria-pressed={on} className={chip(on)}
                          title={on ? "Tap to restart 30 days" : `${t.tickName} + 30 days`}
                          onClick={() => void run(() => updateProfileAsAdmin(userId, premiumPatch(t.id, p.badge)), `${t.name} given for 30 days`)}>
                          {on ? <Check className="h-3.5 w-3.5" /> : <Crown className="h-3.5 w-3.5" />}{t.name}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section>
                  <p className={label}>Aura</p>
                  <p className="mb-2 flex items-center gap-1.5 text-sm text-foreground">
                    <Sparkles className="h-4 w-4 text-primary" />{aura === null ? "Reading Aura…" : `${aura.toLocaleString()} Aura points`}
                  </p>
                  <div className="space-y-2">
                    <input type="number" inputMode="numeric" min={1} value={deductPoints} onChange={(e) => setDeductPoints(e.target.value)}
                      placeholder="Points to deduct" aria-label="Aura points to deduct"
                      className="w-full rounded-xl bg-secondary/60 px-3 py-2.5 text-sm outline-none" />
                    <input type="text" value={deductReason} onChange={(e) => setDeductReason(e.target.value)} maxLength={500}
                      placeholder="Reason (kept in the log)" aria-label="Reason for the deduction"
                      className="w-full rounded-xl bg-secondary/60 px-3 py-2.5 text-sm outline-none" />
                    <button type="button"
                      disabled={busy || !aura || !(Number(deductPoints) >= 1) || deductReason.trim().length < 3}
                      onClick={() => {
                        const pts = Math.min(Math.floor(Number(deductPoints)), aura ?? 0);
                        if (!window.confirm(`Deduct ${pts.toLocaleString()} Aura from ${handle}? This is logged with your reason.`)) return;
                        void run(async () => {
                          const left = await deductAura(userId, pts, deductReason.trim());
                          setDeductPoints(""); setDeductReason("");
                          setAura(left);
                          await loadAura();
                        }, `Aura deducted from ${handle}`);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-destructive/90 py-2.5 text-sm font-semibold text-destructive-foreground disabled:opacity-50">
                      <MinusCircle className="h-4 w-4" />Deduct Aura
                    </button>
                  </div>
                  {adjustments.length > 0 && (
                    <ul className="mt-3 space-y-1.5">
                      {adjustments.map((a) => (
                        <li key={a.id} className="rounded-lg bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                          <span className="font-semibold text-foreground">{a.points.toLocaleString()} Aura</span>
                          {" · "}{new Date(a.created_at).toLocaleDateString()}{" · "}{a.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <button type="button" disabled={busy} onClick={() => void run(() => setFoundingCreator(userId, !founding), founding ? "Founding creator removed" : "Founding creator for 90 days: no fees")}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-secondary py-2.5 text-sm font-semibold text-foreground disabled:opacity-50">
                  <Star className={`h-4 w-4 ${founding ? "fill-amber-300 text-amber-300" : ""}`} />{founding ? "Remove founding creator" : "Make founding creator (90 days, no fees)"}
                </button>
              </>
            )}

            {!self && (banned ? (
              <button type="button" disabled={busy} onClick={() => void run(() => unbanUser(userId), "Ban lifted")}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-secondary py-2.5 text-sm font-semibold text-foreground disabled:opacity-50">Unban {handle}</button>
            ) : (
              <button type="button" disabled={busy} onClick={() => {
                const r = window.prompt(`Reason for banning ${handle}:`, "Violated community rules");
                if (r) void run(() => banUser(userId, r, user?.id), "User banned");
              }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-destructive py-2.5 text-sm font-semibold text-destructive-foreground disabled:opacity-50">
                <Ban className="h-4 w-4" />Ban {handle}
              </button>
            ))}

            {!inConsole && (
              <button type="button" onClick={() => { onClose(); navigate(`/admin?tab=users&q=${encodeURIComponent(p.username ?? "")}`); }}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-border py-2.5 text-sm font-semibold text-foreground">
                <ExternalLink className="h-4 w-4" />Open in admin console
              </button>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default AdminUserSheet;
