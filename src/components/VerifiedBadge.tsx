import { Gem, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { isActive, tierById } from "@/lib/premium";

interface VerifiedBadgeProps {
  isVerified?: boolean | null;
  isOfficial?: boolean | null;
  /** Badge an admin granted: grey | gold | black | all_access (blue is the older Prime Blue tick). */
  badge?: string | null;
  /** When the person's paid Premium ends; while active and verified, their tier's tick shows. */
  premiumUntil?: string | null;
  /** standard (blue) · pro (grey) · max (gold) · ultra (Founder Black). */
  premiumTier?: string | null;
  className?: string;
}

// Scalloped "rosette" like Facebook's and Instagram's verified badge: a 12-point star whose
// corners are rounded by a thick round-joined stroke in the same colour.
const ROSETTE = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 24; i++) {
    const r = i % 2 === 0 ? 9.8 : 8.9;
    const a = (Math.PI / 12) * i - Math.PI / 2;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12 + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(" ");
})();

/** Founder Black (Ultra): black with a gold check and a gold rim, so it can't be mistaken for Pro's grey tick. */
export const FOUNDER_TICK = { color: "#111111", check: "#F5C542", rim: "#F5C542" } as const;

/** The tick itself, in a fixed colour that never follows the app theme. `rim` draws a thin outline round it. */
export const TickIcon = ({ color = "#0866FF", check = "#fff", rim, className }: { color?: string; check?: string; rim?: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={cn("h-4 w-4", className)} aria-hidden="true">
    {rim && <polygon points={ROSETTE} fill={rim} stroke={rim} strokeWidth="4.4" strokeLinejoin="round" />}
    <polygon points={ROSETTE} fill={color} stroke={color} strokeWidth="2.8" strokeLinejoin="round" />
    <path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke={check} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The tick for a Premium tier: Ultra gets the Founder Black look, every other tier a plain tick in its colour. */
export const TierTick = ({ tierId, color, className }: { tierId?: string | null; color?: string; className?: string }) =>
  tierId === "ultra" ? <TickIcon {...FOUNDER_TICK} className={className} /> : <TickIcon color={color} className={className} />;

/** Blue tick (ID checked or given by an admin), the tier's tick for checked Premium members, official shield, or an admin badge. */
const VerifiedBadge = ({ isVerified, isOfficial, badge, premiumUntil, premiumTier, className }: VerifiedBadgeProps) => {
  const wrap = (title: string, node: React.ReactNode) => (
    <span title={title} aria-label={title} role="img" className={cn("inline-flex shrink-0 items-center align-middle", className)}>{node}</span>
  );
  if (isOfficial) return wrap("Official Primegram account", <ShieldCheck className="h-4 w-4 text-[#F5B800] drop-shadow-[0_0_6px_rgba(245,184,0,0.8)]" />);
  const tier = isActive(premiumUntil) ? tierById(premiumTier ?? "standard") : undefined;
  // Premium gives the perks straight away; its tick only shows once the ID check has passed.
  if (tier && isVerified && tier.id !== "standard") {
    return wrap(`Primegram Premium ${tier.name}`, <TierTick tierId={tier.id} color={tier.tick} />);
  }
  if (badge === "gold") return wrap("Prime Gold", <TickIcon color="#E8A800" />);
  if (badge === "grey") return wrap("Prime Grey", <TickIcon color="#8A8D91" />);
  if (badge === "black") return wrap("Founder Black", <TickIcon {...FOUNDER_TICK} />);
  if (badge === "all_access") return wrap("Prime All Access", <Gem className="h-4 w-4 text-[#F5B800] drop-shadow-[0_0_6px_rgba(236,72,153,0.8)]" />);
  if (isVerified) return wrap("Verified", <TickIcon />);
  if (badge === "blue") return wrap("Verified", <TickIcon />);
  return null;
};

export default VerifiedBadge;
