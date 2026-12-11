import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useRoles } from "@/hooks/useRole";

/** What the wallet sells. Prices are enforced again by prime_subscribe on the server. */
export const PLANS = {
  premium: {
    id: "premium", name: "Primegram Premium", price: 500,
    perks: [
      "Blue tick on your profile, posts, reels and in search",
      "Custom app icons for your home screen",
      "Message sellers in the Garage",
    ],
  },
  icons: {
    id: "icons", name: "App icons", price: 100,
    perks: ["Every custom home-screen icon"],
  },
} as const;
export type PlanId = keyof typeof PLANS;

/** Badges only an admin can give. They are shown on the Premium page so people know they exist. */
export const ADMIN_BADGES = [
  { id: "gold", name: "Prime Gold", note: "Businesses and brands" },
  { id: "black", name: "Founder Black", note: "Founding members" },
  { id: "all_access", name: "All Access", note: "Partners" },
  { id: "official", name: "Official", note: "Primegram's own accounts" },
] as const;

export const isActive = (until?: string | null) => !!until && new Date(until).getTime() > Date.now();

type MyPerks = { premium_until: string | null; icons_until: string | null; badge: string | null; is_official: boolean | null; is_verified: boolean | null };

/** The signed-in person's Premium, app-icon access and badges. */
export const usePremium = () => {
  const { user } = useAuth();
  const { isAdmin } = useRoles();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["my-perks", user?.id],
    enabled: !!user?.id,
    staleTime: 30_000,
    queryFn: async (): Promise<MyPerks | null> => {
      const { data } = await supabase.from("profiles").select("premium_until, icons_until, badge, is_official, is_verified").eq("user_id", user!.id).maybeSingle();
      return (data as MyPerks | null) ?? null;
    },
  });
  const me = q.data;
  const premium = isAdmin || isActive(me?.premium_until);
  // Admin-granted badges (gold, black, all access, official) include every premium perk.
  const adminBadge = !!me?.badge || !!me?.is_official;
  return {
    loading: q.isLoading,
    premium: premium || adminBadge,
    premiumUntil: me?.premium_until ?? null,
    iconsUntil: me?.icons_until ?? null,
    canUseIcons: premium || adminBadge || isActive(me?.icons_until),
    refresh: () => qc.invalidateQueries({ queryKey: ["my-perks", user?.id] }),
  };
};
