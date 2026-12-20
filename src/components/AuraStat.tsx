import { useEffect, useRef, useState } from "react";
import { auraLevelIndex, levelFor } from "@/components/ProfileDashboards";

/** Gradient stops and glow for each Aura level, in the same order as the levels (Spark, Glow, Radiant, Blazing, Legend). */
const LEVEL_COLORS = [
  { a: "#94a3b8", b: "#7dd3fc", glow: "rgba(125,211,252,.25)" },
  { a: "#38bdf8", b: "#6366f1", glow: "rgba(56,189,248,.45)" },
  { a: "#a78bfa", b: "#e879f9", glow: "rgba(217,70,239,.5)" },
  { a: "#fbbf24", b: "#f97316", glow: "rgba(251,146,60,.55)" },
  { a: "#fde047", b: "#f59e0b", glow: "rgba(250,204,21,.65)" },
];

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
/** Exact up to 999, then 1.2K, 3.1M, so the pill fits beside Followers on a small phone. */
export const formatAura = (n: number) => (n < 1000 ? String(Math.round(n)) : compact.format(n));

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Counts up from the last shown value to `target` (skipped when the person asked for less motion). */
function useCountUp(target: number | null, ms = 900) {
  const [shown, setShown] = useState<number | null>(target);
  const cur = useRef(0);
  useEffect(() => {
    if (target === null) return;
    if (reducedMotion() || target === cur.current) { cur.current = target; setShown(target); return; }
    const start = performance.now(), a = cur.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / ms), v = a + (target - a) * (1 - Math.pow(1 - p, 3));
      cur.current = v; setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return shown;
}

/**
 * Aura points shown in a profile's stats row, beside Followers: a liquid-glass pill whose rim spins in the colours of
 * the person's Aura level, with a shimmering number that counts up. Tapping it opens the Aura dashboard.
 */
const AuraStat = ({ aura, onClick, tone = "dark" }: { aura: number | null; onClick?: () => void; tone?: "dark" | "theme" }) => {
  const shown = useCountUp(aura);
  const i = aura === null ? 0 : auraLevelIndex(aura);
  const level = aura === null ? null : levelFor(aura);
  const c = LEVEL_COLORS[i] ?? LEVEL_COLORS[0];
  const label = aura === null ? "Aura points loading" : `${aura.toLocaleString()} Aura points, ${level!.name} level. Open Aura`;
  return (
    <button type="button" onClick={onClick} aria-label={label} title={level ? `${level.name} aura` : undefined}
      className="depth-press flex flex-col items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl">
      <span className={`aura-stat ${i >= 3 ? "aura-stat--hot" : ""}`}
        style={{ "--aura-a": c.a, "--aura-b": c.b, "--aura-glow": c.glow, "--aura-speed": `${4.2 - i * 0.5}s` } as React.CSSProperties}>
        <span className="aura-stat__core">
          <span className="aura-stat__num text-base">{shown === null ? "–" : formatAura(shown)}</span>
        </span>
      </span>
      <span className={`mt-0.5 flex items-center gap-0.5 ${tone === "dark" ? "text-[10px] text-white/65" : "text-caption text-muted-foreground"}`}
        style={{ "--aura-a": c.a, "--aura-b": c.b } as React.CSSProperties}>
        <svg viewBox="0 0 10 10" className="aura-stat__spark" aria-hidden="true"><path d="M5 0 L6 4 L10 5 L6 6 L5 10 L4 6 L0 5 L4 4 Z" /></svg>
        Aura
      </span>
    </button>
  );
};

export default AuraStat;
