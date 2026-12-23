import { supabase } from "@/integrations/supabase/client";
import { TIER_BADGE } from "@/lib/premium";

/** Admin actions shared by the admin console and the admin tools inside the normal app. */

export type AdminProfile = {
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  is_verified: boolean | null;
  is_official: boolean | null;
  badge: string | null;
  premium_tier: string | null;
  premium_until: string | null;
  founding_creator_until?: string | null;
};

export const ADMIN_PROFILE_COLS = "user_id, username, display_name, avatar_url, is_verified, is_official, badge, premium_tier, premium_until, founding_creator_until";

export const BADGE_OPTIONS: [string, string][] = [
  ["", "No badge"],
  ["verified", "Blue tick (verified)"],
  ["official", "Official (gold shield)"],
  ["blue", "Blue tick (old Prime Blue)"],
  ["grey", "Prime Grey"],
  ["gold", "Prime Gold"],
  ["black", "Founder Black"],
  ["all_access", "All Access"],
];

/** The badge select's value for a profile. */
export const badgeValue = (p: Pick<AdminProfile, "is_official" | "badge" | "is_verified">) =>
  p.is_official ? "official" : p.badge ?? (p.is_verified ? "verified" : "");

/** Profile changes for a badge picked in the select. */
export const badgePatch = (v: string) => ({
  is_official: v === "official",
  is_verified: v === "verified",
  badge: ["blue", "grey", "gold", "black", "all_access"].includes(v) ? v : null,
});

/**
 * Profile changes for granting a Premium tier (30 days, free) or removing it ("" ).
 * A granted tier comes with its badge (blue, grey, gold, black), which stays until an admin removes it;
 * removing Premium removes that badge too. All Access is kept.
 */
export const premiumPatch = (tier: string, currentBadge: string | null) => {
  if (tier) {
    return {
      premium_tier: tier,
      premium_until: new Date(Date.now() + 30 * 86400000).toISOString(),
      badge: currentBadge === "all_access" ? currentBadge : TIER_BADGE[tier] ?? null,
    };
  }
  return { premium_until: null, ...(currentBadge && currentBadge !== "all_access" ? { badge: null } : {}) };
};

export const updateProfileAsAdmin = async (userId: string, patch: Record<string, unknown>) => {
  const { error } = await supabase.from("profiles").update(patch as never).eq("user_id", userId);
  if (error) throw error;
};

export const banUser = async (userId: string, reason: string, by?: string) => {
  const { error } = await supabase.from("user_bans" as never).upsert({ user_id: userId, reason, banned_by: by } as never);
  if (error) throw error;
};

export const unbanUser = async (userId: string) => {
  const { error } = await supabase.from("user_bans" as never).delete().eq("user_id", userId);
  if (error) throw error;
};

export const isBanned = async (userId: string) => {
  const { data } = await supabase.from("user_bans" as never).select("user_id").eq("user_id", userId).maybeSingle();
  return !!data;
};

export const setFoundingCreator = async (userId: string, on: boolean) => {
  const { error } = await supabase.rpc("admin_set_founding_creator" as never, { _user: userId, _on: on } as never);
  if (error) throw error;
};

export const deleteContent = async (table: "posts" | "reels" | "post_comments", id: string) => {
  const { error, count } = await supabase.from(table).delete({ count: "exact" }).eq("id", id);
  if (error) throw error;
  if (count === 0) throw new Error("You can't remove this (staff content is protected).");
};

/** Give or remove someone's blue tick. Full admins and minor admins can do this; the server checks who may. */
/** Full admins only: takes Aura points off an account (at most what it has), logged with the reason. Returns the new Aura. */
export const deductAura = async (userId: string, points: number, reason: string) => {
  const { data, error } = await supabase.rpc("admin_deduct_aura" as never, { _user: userId, _points: points, _reason: reason } as never);
  if (error) throw error;
  return Number(data ?? 0);
};

export interface AuraAdjustment { id: string; points: number; reason: string; created_at: string; admin_id: string | null }

/** The latest Aura deductions on one account (readable by full admins only). */
export const auraAdjustments = async (userId: string): Promise<AuraAdjustment[]> => {
  const { data } = await (supabase.from as any)("aura_adjustments").select("id, points, reason, created_at, admin_id")
    .eq("user_id", userId).order("created_at", { ascending: false }).limit(5);
  return (data ?? []) as AuraAdjustment[];
};

export const setBlueTick = async (userId: string, on: boolean) => {
  const { error } = await supabase.rpc("admin_set_blue_tick" as never, { _user: userId, _on: on } as never);
  if (error) throw error;
};
