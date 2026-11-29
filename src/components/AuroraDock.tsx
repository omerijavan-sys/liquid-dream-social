import { useEffect, useRef } from "react";
import { motion, useAnimationControls } from "framer-motion";
import AuroraAura from "./AuroraAura";

const SIZE = 60, M = 12, TOP = 64, BOTTOM = 96;
type Corner = "tl" | "tr" | "bl" | "br";
const read = (): Corner => { try { const c = localStorage.getItem("aurora_orb_corner"); if (c === "tl" || c === "tr" || c === "bl" || c === "br") return c; } catch { /* ignore */ } return "bl"; };
const spot = (c: Corner) => ({ x: c[1] === "l" ? M : window.innerWidth - SIZE - M, y: c[0] === "t" ? TOP : window.innerHeight - SIZE - BOTTOM });

/** Aurora shrunk to a free-floating orb. Drag it anywhere; it settles into the nearest corner. Tap to bring her back. */
const AuroraDock = ({ onRestore, state = "idle", level = 0 }: { onRestore: () => void; state?: "idle" | "listening" | "thinking" | "speaking"; level?: number }) => {
  const controls = useAnimationControls();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    controls.set({ ...spot(read()), scale: 0.4, opacity: 0 });
    void controls.start({ scale: 1, opacity: 1, transition: { type: "spring", stiffness: 340, damping: 22 } });
    const onResize = () => void controls.start({ ...spot(read()), transition: { duration: 0.2 } });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [controls]);
  const settle = () => {
    const r = ref.current?.getBoundingClientRect(); if (!r) return;
    const c: Corner = `${r.top + r.height / 2 < window.innerHeight / 2 ? "t" : "b"}${r.left + r.width / 2 < window.innerWidth / 2 ? "l" : "r"}` as Corner;
    try { localStorage.setItem("aurora_orb_corner", c); } catch { /* ignore */ }
    void controls.start({ ...spot(c), transition: { type: "spring", stiffness: 320, damping: 26 } });
  };
  return (
    <motion.div
      ref={ref} role="button" aria-label="Open Aurora" tabIndex={0}
      drag dragMomentum={false} dragElastic={0}
      animate={controls} onTap={onRestore} onDragEnd={settle}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onRestore(); }}
      whileTap={{ scale: 0.94 }}
      style={{ width: SIZE, height: SIZE, left: 0, top: 0, filter: "drop-shadow(0 6px 14px rgba(80,60,220,.55))" }}
      className="fixed z-[80] cursor-grab touch-none select-none active:cursor-grabbing"
    >
      <AuroraAura size={SIZE} level={level} state={state} />
    </motion.div>
  );
};
export default AuroraDock;
