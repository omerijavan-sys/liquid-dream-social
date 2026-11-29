import { useId } from "react";

/**
 * Aurora's orb: the glass sphere artwork (blue rim, purple plasma, circuit rings). The plasma slowly spins inside a
 * fixed glass rim, with a smoky glow behind it. `level` (0-1) makes it swell with the voice; `state` changes its energy.
 */
const AuroraAura = ({ size = 180, level = 0, state = "idle", children }: { size?: number; level?: number; state?: "idle" | "listening" | "thinking" | "speaking"; children?: React.ReactNode }) => {
  const uid = useId().replace(/:/g, "");
  const boost = 1 + Math.min(1, level) * 0.14 + (state === "speaking" ? 0.04 : 0);
  const speed = state === "thinking" ? 0.45 : state === "listening" ? 0.8 : state === "speaking" ? 0.7 : 1;
  const small = size < 90;
  // artwork spans 1.06x the sphere radius, so scale the image box to keep the sphere at `size`
  const art = size * 1.06;
  const img: React.CSSProperties = { position: "absolute", left: (size - art) / 2, top: (size - art) / 2, width: art, height: art, pointerEvents: "none", userSelect: "none" };
  return (
    <div style={{ width: size, height: size, position: "relative" }} aria-hidden={children ? undefined : true}>
      <style>{`
        @keyframes aurora-spin-${uid} { to { transform: rotate(360deg); } }
        @keyframes aurora-breathe-${uid} { 0%,100% { opacity: .65; transform: scale(1) } 50% { opacity: 1; transform: scale(1.07) } }
        @media (prefers-reduced-motion: reduce) { .aurora-anim-${uid}, .aurora-anim-${uid} * { animation: none !important; } }
      `}</style>
      <div className={`aurora-anim-${uid}`} style={{ position: "absolute", inset: 0, transform: `scale(${boost})`, transition: "transform .12s ease-out" }}>
        <div style={{ position: "absolute", inset: "-26%", borderRadius: "50%", background: "radial-gradient(circle, rgba(124,58,237,.5) 0%, rgba(59,130,246,.3) 45%, transparent 70%)", filter: `blur(${small ? 8 : 22}px)`, animation: `aurora-breathe-${uid} ${3.4 * speed}s ease-in-out infinite` }} />
        <img src="/aurora/orb-core.webp" alt="" draggable={false} style={{ ...img, borderRadius: "50%", animation: `aurora-spin-${uid} ${26 * speed}s linear infinite` }} />
        <img src="/aurora/orb-rim.webp" alt="" draggable={false} style={img} />
      </div>
      {children && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{children}</div>}
    </div>
  );
};
export default AuroraAura;
