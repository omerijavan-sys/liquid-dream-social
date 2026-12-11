import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Ban, ExternalLink, Loader2, Shield, Star, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useRoles } from "@/hooks/useRole";
import { isActive, TIERS } from "@/lib/premium";
import VerifiedBadge from "@/components/VerifiedBadge";
import {
  ADMIN_PROFILE_COLS, BADGE_OPTIONS, badgePatch, badgeValue, banUser, isBanned, premiumPatch,
  setFoundingCreator, unbanUser, updateProfileAsAdmin, type AdminProfile,
} from "@/features/admin/adminActions";

/**
 * Admin tools for one person, right where you meet them in the app (their profile or one of their posts),
 * so admins don't have to go to the admin console. Minor admins get ban/unban; full admins also get
 * badges, Premium and founding creator.
 */
const AdminUserSheet = ({ userId, onClose }: { userId: string; onClose: () => void }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin, isModerator } = useRoles();
  const [p, setP] = useState<AdminProfile | null>(null);
  const [banned, setBanned] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [{ data }, b] = await Promise.all([
      supabase.from("profiles").select(ADMIN_PROFILE_COLS).eq("user_id", userId).maybeSingle(),
      isBanned(userId),
    ]);
    setP(data as unknown as AdminProfile | null);
    setBanned(b);
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); await load(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "That didn't work"); }
    finally { setBusy(false); }
  };

  if (!isModerator) return null;
  const name = p?.username ? `@${p.username}` : "this user";
  const self = user?.id === userId;
  const founding = !!p?.founding_creator_until && new Date(p.founding_creator_until) > new Date();
  const select = "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground";

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-background p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <span className="flex items-center gap-2 font-semibold text-foreground"><Shield className="h-5 w-5 text-red-400" />Admin · {name}</span>
          <button type="button" onClick={onClose} aria-label="Close admin tools"><X className="h-5 w-5 text-foreground" /></button>
        </div>
        {!p ? <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div> : (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-2xl bg-secondary/60 p-3">
              {p.avatar_url ? <img src={p.avatar_url} alt="" className="h-11 w-11 rounded-full object-cover" /> : <span className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary font-semibold">{(p.username || "U")[0].toUpperCase()}</span>}
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 truncate text-sm font-semibold text-foreground">{name}<VerifiedBadge isVerified={p.is_verified} isOfficial={p.is_official} badge={p.badge} premiumUntil={p.premium_until} premiumTier={p.premium_tier} /></p>
                <p className="truncate text-xs text-muted-foreground">
                  {isActive(p.premium_until) ? `Premium ${p.premium_tier ?? ""} until ${new Date(p.premium_until!).toLocaleDateString()}` : "No Premium"}
                  {banned ? " · Banned" : ""}{founding ? " · Founding creator" : ""}
                </p>
              </div>
            </div>

            {isAdmin && (
              <>
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">Premium (comes with its badge)</span>
                  <select aria-label="Premium tier" disabled={busy} className={select} value={isActive(p.premium_until) ? p.premium_tier ?? "standard" : ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (!v && !window.confirm(`Remove Premium and its badge from ${name}?`)) return;
                      void run(() => updateProfileAsAdmin(userId, premiumPatch(v, p.badge)), v ? "Premium and badge granted for 30 days" : "Premium removed");
                    }}>
                    <option value="">No Premium</option>
                    {TIERS.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.tickName} badge + 30 days</option>)}
                  </select>
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">Badge</span>
                  <select aria-label="Badge" disabled={busy} className={select} value={badgeValue(p)}
                    onChange={(e) => void run(() => updateProfileAsAdmin(userId, badgePatch(e.target.value)), "Badge updated")}>
                    {BADGE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                <button type="button" disabled={busy} onClick={() => void run(() => setFoundingCreator(userId, !founding), founding ? "Founding creator removed" : "Founding creator for 90 days: no fees")}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-secondary py-2.5 text-sm font-semibold text-foreground disabled:opacity-50">
                  <Star className={`h-4 w-4 ${founding ? "fill-amber-300 text-amber-300" : ""}`} />{founding ? "Remove founding creator" : "Make founding creator (90 days, no fees)"}
                </button>
              </>
            )}

            {!self && (banned ? (
              <button type="button" disabled={busy} onClick={() => void run(() => unbanUser(userId), "Ban lifted")}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-secondary py-2.5 text-sm font-semibold text-foreground disabled:opacity-50">Unban {name}</button>
            ) : (
              <button type="button" disabled={busy} onClick={() => {
                const r = window.prompt(`Reason for banning ${name}:`, "Violated community rules");
                if (r) void run(() => banUser(userId, r, user?.id), "User banned");
              }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-destructive py-2.5 text-sm font-semibold text-destructive-foreground disabled:opacity-50">
                <Ban className="h-4 w-4" />Ban {name}
              </button>
            ))}

            <button type="button" onClick={() => { onClose(); navigate(`/admin?tab=users&q=${encodeURIComponent(p.username ?? "")}`); }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-border py-2.5 text-sm font-semibold text-foreground">
              <ExternalLink className="h-4 w-4" />Open in admin console
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default AdminUserSheet;
