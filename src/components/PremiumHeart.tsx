import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Heart } from "lucide-react";
import { usePremium } from "@/lib/premium";

/** Heart colours: blue, silver, gold, and a black heart with a gold edge for Ultra. */
const heartStyle = (level: number) => {
  const l = Math.min(Math.max(level, 1), 4);
  const glow = ["#0866FF", "#C0C4CA", "#E8A800", "#E8A800"][l - 1];
  return { glow, color: l === 4 ? "#E8A800" : glow, fill: l === 4 ? "#0B0B0F" : glow };
};

const SPARKS = Array.from({ length: 8 }, (_, i) => (i * Math.PI * 2) / 8);

/**
 * The like heart. Premium members get the premium like: a heart in their tick colour
 * with a glow and a burst of sparks each time they like.
 */
export const PremiumHeart = ({ liked, className = "w-6 h-6", idleClass = "text-foreground", likedClass = "fill-like text-like" }: {
  liked: boolean; className?: string; idleClass?: string; likedClass?: string;
}) => {
  const { level } = usePremium();
  const [burst, setBurst] = useState(0);
  const was = useRef(liked);
  useEffect(() => {
    if (liked && !was.current && level > 0) setBurst(Date.now());
    was.current = liked;
  }, [liked, level]);
  if (!liked) return <Heart className={`${className} ${idleClass} transition-colors`} />;
  if (level <= 0) return <Heart className={`${className} ${likedClass} transition-colors`} />;
  const { glow: color, color: stroke, fill } = heartStyle(level);
  return (
    <span className="relative inline-flex">
      <Heart className={`${className} transition-colors`} style={{ color: stroke, fill, filter: `drop-shadow(0 0 6px ${color}aa)` }} />
      <AnimatePresence>
        {burst > 0 && SPARKS.map((a, i) => (
          <motion.span
            key={`${burst}-${i}`}
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{ x: Math.cos(a) * 18, y: Math.sin(a) * 18, opacity: 0, scale: 0.4 }}
            transition={{ duration: 0.55, ease: "easeOut" }}
            onAnimationComplete={() => { if (i === 0) setBurst(0); }}
            className="pointer-events-none absolute left-1/2 top-1/2 -ml-[3px] -mt-[3px] h-1.5 w-1.5 rounded-full"
            style={{ background: i % 2 ? color : "#fff", boxShadow: `0 0 6px ${color}` }}
          />
        ))}
      </AnimatePresence>
    </span>
  );
};

/** The big double-tap heart. Premium members see theirs in their tick colour. */
export const PremiumBigHeart = ({ className = "w-20 h-20", fallbackClass = "fill-like text-like drop-shadow-2xl" }: { className?: string; fallbackClass?: string }) => {
  const { level } = usePremium();
  if (level <= 0) return <Heart className={`${className} ${fallbackClass}`} />;
  const { glow: color, color: stroke, fill } = heartStyle(level);
  return (
    <span className="relative inline-flex">
      <Heart className={className} style={{ color: stroke, fill, filter: `drop-shadow(0 0 24px ${color})` }} />
      {SPARKS.map((a, i) => (
        <motion.span
          key={i}
          initial={{ x: 0, y: 0, opacity: 1 }}
          animate={{ x: Math.cos(a) * 70, y: Math.sin(a) * 70, opacity: 0 }}
          transition={{ duration: 0.7, ease: "easeOut" }}
          className="absolute left-1/2 top-1/2 -ml-1 -mt-1 h-2 w-2 rounded-full"
          style={{ background: i % 2 ? color : "#fff", boxShadow: `0 0 10px ${color}` }}
        />
      ))}
    </span>
  );
};
