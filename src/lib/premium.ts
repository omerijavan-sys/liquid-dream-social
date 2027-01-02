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
    tagline: "Get verified and stand out",
    perks: [
      "Blue tick on your profile, posts, reels and in search, after an ID check",
      "Premium like: your likes glow in your tick colour",
      "Profile accent colour and a coloured ring around your photo",
      "Chat wallpapers and extra premium reactions",
      "Classic app icons",
    ],
  },
  {
    id: "pro", name: "Pro", price: 5000, tick: "#8A8D91", tickName: "Grey tick",
    tagline: "For creators who post every week",
    perks: [
      "Grey tick, after an ID check",
      "Schedule posts up to 30 days ahead",
      "Insights: reach, likes, comments, profile visits and followers gained",
      "Links in your stories",
      "Video profile cover: a 10-second clip that loops behind your profile",
      "HD uploads: sharper photos and videos",
      "3 free Starter boosts every month",
      "Colour-glass app icons",
      "Everything in Standard",
    ],
  },
  {
    id: "max", name: "Max", price: 15000, tick: "#E8A800", tickName: "Gold tick, after an ID check",
    tagline: "For businesses and big creators",
    perks: [
      "Gold tick",
      "Impersonation protection: we watch for copies of your account",
      "Priority support from the Primegram team",
      "A song on your profile and a Contact button",
      "10 free Starter or Explore boosts every month, free crush reveals",
      "Neon X app icons",
      "Everything in Pro",
    ],
  },
  {
    id: "ultra", name: "Ultra", price: 40000, tick: "#111111", tickName: "Founder Black tick",
    tagline: "Every feature, no limits",
    perks: [
      "Founder Black tick (after an ID check) and the animated Founder ring",
      "Featured at the top of search",
      "Founder app icons, only for Ultra",
      "Unlimited free boosts of every kind, Trending included",
      "Every Primegram feature unlocked, and new ones first",
      "Everything in Max",
    ],
  },
];
export const ICONS_PLAN = { id: "icons" as const, name: "App icons", price: 100 };
export const tierById = (id?: string | null) => TIERS.find((t) => t.id === id);
export const planPrice = (id: PlanId) => (id === "icons" ? ICONS_PLAN.price : tierById(id)!.price);
export const planName = (id: PlanId) => (id === "icons" ? ICONS_PLAN.name : `Premium ${tierById(id)!.name}`);

export const isActive = (until?: string | null) => !!until && new Date(until).getTime() > Date.now();
const LEVEL: Record<string, number> = { standard: 1, pro: 2, max: 3, ultra: 4 };
/** Admin-given badges from before tiers existed count as the matching tier. */
const BADGE_LEVEL: Record<string, number> = { blue: 1, grey: 2, gold: 3, black: 4, all_access: 4 };
/** The badge an admin-granted tier comes with. */
export const TIER_BADGE: Record<string, string> = { standard: "blue", pro: "grey", max: "gold", ultra: "black" };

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

/** Premium level of any profile from its public fields (0 none … 4 Ultra). Used to show perks on other people's profiles. */
export const levelOfProfile = (p?: { premium_tier?: string | null; premium_until?: string | null; badge?: string | null; is_official?: boolean | null } | null) => {
  if (!p) return 0;
  const paid = isActive(p.premium_until) ? LEVEL[p.premium_tier ?? ""] ?? 0 : 0;
  return Math.max(paid, BADGE_LEVEL[p.badge ?? ""] ?? 0, p.is_official ? 4 : 0);
};

/** The tick colour that goes with a level (for the premium like and the tier ring). */
export const tierColorOfLevel = (level: number) => TIERS[Math.min(Math.max(level, 1), 4) - 1].tick;

/** Profile accent colours (Standard and up). */
export const ACCENTS = ["#0866FF", "#7C4DFF", "#E91E63", "#FF5722", "#E8A800", "#22C55E", "#06B6D4", "#F43F5E", "#A855F7", "#94A3B8"];

/** Avatar rings. "founder" is Ultra only and animated. */
export const RINGS: { id: string; name: string; min: number; css: string }[] = [
  { id: "tier", name: "Tick colour", min: 1, css: "" },
  { id: "aurora", name: "Aurora", min: 1, css: "conic-gradient(from 0deg, #7C4DFF, #22D3EE, #22C55E, #7C4DFF)" },
  { id: "sunset", name: "Sunset", min: 1, css: "conic-gradient(from 0deg, #F97316, #EC4899, #FACC15, #F97316)" },
  { id: "ocean", name: "Ocean", min: 1, css: "conic-gradient(from 0deg, #0EA5E9, #6366F1, #06B6D4, #0EA5E9)" },
  { id: "neon", name: "Neon", min: 1, css: "conic-gradient(from 0deg, #A3E635, #F0ABFC, #67E8F9, #A3E635)" },
  { id: "founder", name: "Founder (animated)", min: 4, css: "conic-gradient(from 0deg, #000, #E8A800, #fff, #E8A800, #000)" },
];

/** Chat wallpapers (Standard and up). Only you see the one you pick. */
export const WALLPAPERS: { id: string; name: string; css: string }[] = [
  { id: "none", name: "None", css: "" },
  { id: "aurora", name: "Aurora", css: "radial-gradient(ellipse at 20% 10%, rgba(124,77,255,.35), transparent 55%), radial-gradient(ellipse at 80% 90%, rgba(34,211,238,.28), transparent 55%)" },
  { id: "sunset", name: "Sunset", css: "linear-gradient(160deg, rgba(249,115,22,.30), rgba(236,72,153,.25) 50%, rgba(30,27,75,.35))" },
  { id: "ocean", name: "Ocean", css: "linear-gradient(180deg, rgba(14,165,233,.28), rgba(30,58,138,.35))" },
  { id: "forest", name: "Forest", css: "linear-gradient(200deg, rgba(34,197,94,.25), rgba(6,78,59,.40))" },
  { id: "gold", name: "Gold", css: "radial-gradient(circle at 50% 0%, rgba(232,168,0,.35), transparent 60%), linear-gradient(180deg, rgba(0,0,0,0), rgba(120,80,0,.25))" },
  { id: "dots", name: "Dots", css: "radial-gradient(rgba(255,255,255,.12) 1px, transparent 1.5px) 0 0 / 18px 18px" },
];

/** Extra message reactions for Premium members. */
export const PREMIUM_REACTIONS = ["💎", "👑", "🦁", "💯", "🥂", "🤯"];

/** Which app-icon sets each level unlocks (the 100 KES icons plan unlocks Classic). */
export const ICON_SET_LEVEL = { classic: 1, glass: 2, neon: 3, founder: 4 } as const;
