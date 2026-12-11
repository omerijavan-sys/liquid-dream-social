import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useRoles } from "@/hooks/useRole";

export type TierId = "standard" | "pro" | "max" | "ultra";
export type PlanId = TierId | "icons";

/**
 * Premium tiers, modelled on Meta Verified's tiers. Prices are monthly in KES and enforced on the server
 * (premium_plans); each tier includes everything in the tiers before it.
 */
export const TIERS: { id: TierId; name: string; price: number; tick: string; tickName: string; tagline: string; perks: string[] }[] = [
  {
    id: "standard", name: "Standard", price: 500, tick: "#0866FF", tickName: "Blue tick",
    tagline: "Get verified",
    perks: ["Blue tick on your profile, posts, reels and in search", "Custom app icons", "Message sellers in the Garage"],
  },
  {
    id: "pro", name: "Pro", price: 5000, tick: "#8A8D91", tickName: "Grey tick",
    tagline: "For creators who post every week",
    perks: ["Grey tick", "3 free Starter boosts every month", "Everything in Standard"],
  },
  {
    id: "max", name: "Max", price: 15000, tick: "#E8A800", tickName: "Gold tick",
    tagline: "For businesses and big creators",
    perks: ["Gold tick", "10 free Starter or Explore boosts every month", "Free crush reveals", "Everything in Pro"],
  },
  {
    id: "ultra", name: "Ultra", price: 40000, tick: "#111111", tickName: "Founder Black tick",
    tagline: "Every feature, no limits",
    perks: ["Founder Black tick", "Unlimited free boosts of every kind, Trending included", "Every Primegram feature unlocked", "Everything in Max"],
  },
];
export const ICONS_PLAN = { id: "icons" as const, name: "App icons", price: 100 };
export const tierById = (id?: string | null) => TIERS.find((t) => t.id === id);
export const planPrice = (id: PlanId) => (id === "icons" ? ICONS_PLAN.price : tierById(id)!.price);
export const planName = (id: PlanId) => (id === "icons" ? ICONS_PLAN.name : `Premium ${tierById(id)!.name}`);

export const isActive = (until?: string | null) => !!until && new Date(until).getTime() > Date.now();
const LEVEL: Record<string, number> = { standard: 1, pro: 2, max: 3, ultra: 4 };
/** Admin-given badges from before tiers existed count as the matching tier. */
const BADGE_LEVEL: Record<string, number> = { blue: 1, gold: 3, black: 4, all_access: 4 };

type MyPerks = { premium_tier: string | null; premium_until: string | null; icons_until: string | null; badge: string | null; is_official: boolean | null };

/** The signed-in person's Premium tier and app-icon access. */
export const usePremium = () => {
  const { user } = useAuth();
  const { isAdmin } = useRoles();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["my-perks", user?.id],
    enabled: !!user?.id,
    staleTime: 30_000,
    queryFn: async (): Promise<MyPerks | null> => {
      const { data } = await supabase.from("profiles").select("premium_tier, premium_until, icons_until, badge, is_official").eq("user_id", user!.id).maybeSingle();
      return (data as MyPerks | null) ?? null;
    },
  });
  const me = q.data;
  const paidLevel = isActive(me?.premium_until) ? LEVEL[me?.premium_tier ?? ""] ?? 0 : 0;
  const level = Math.max(paidLevel, BADGE_LEVEL[me?.badge ?? ""] ?? 0, me?.is_official || isAdmin ? 4 : 0);
  return {
    loading: q.isLoading,
    level,
    tier: paidLevel ? (me?.premium_tier as TierId) : null,
    premium: level > 0,
    premiumUntil: me?.premium_until ?? null,
    iconsUntil: me?.icons_until ?? null,
    canUseIcons: level > 0 || isActive(me?.icons_until),
    refresh: () => qc.invalidateQueries({ queryKey: ["my-perks", user?.id] }),
  };
};
