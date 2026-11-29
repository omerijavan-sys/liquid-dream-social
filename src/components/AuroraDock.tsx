import { motion } from "framer-motion";
import AuroraAura from "./AuroraAura";

/** Aurora shrunk to a small orb on the left edge of the screen. Tap to bring her back; drag to move it up or down. */
const AuroraDock = ({ onRestore, state = "idle", level = 0 }: { onRestore: () => void; state?: "idle" | "listening" | "thinking" | "speaking"; level?: number }) => (
  <motion.button
    type="button" aria-label="Open Aurora"
    drag="y" dragMomentum={false} dragElastic={0.1} dragConstraints={{ top: -260, bottom: 260 }}
    onTap={onRestore}
    initial={{ x: -60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -60, opacity: 0 }}
    transition={{ type: "spring", stiffness: 380, damping: 30 }}
    className="fixed left-0 top-1/2 z-[80] -translate-y-1/2 touch-none rounded-r-full border border-l-0 border-white/20 bg-black/60 py-1.5 pl-0.5 pr-2 shadow-xl backdrop-blur-xl"
  >
    <AuroraAura size={52} level={level} state={state} />
  </motion.button>
);
export default AuroraDock;
