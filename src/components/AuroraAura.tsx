import { useId } from "react";

/**
 * Aurora's orb: a glass sphere with a bright blue rim, purple plasma swirling inside, circuit rings and
 * a smoky glow around it. `level` (0-1) makes it swell with the voice; `state` changes its energy.
 * Pure SVG + CSS animation, so it stays smooth at any size, including the 52px dock orb.
 */
const AuroraAura = ({ size = 180, level = 0, state = "idle", children }: { size?: number; level?: number; state?: "idle" | "listening" | "thinking" | "speaking"; children?: React.ReactNode }) => {
  const uid = useId().replace(/:/g, "");
  const boost = 1 + Math.min(1, level) * 0.16 + (state === "speaking" ? 0.04 : 0);
  const speed = state === "thinking" ? 0.5 : state === "listening" ? 0.8 : state === "speaking" ? 0.7 : 1;
  const small = size < 90;
  const spin = (s: number, rev = false): React.CSSProperties => ({ transformOrigin: "100px 100px", animation: `aurora-spin-${uid} ${s * speed}s linear infinite ${rev ? "reverse" : "normal"}` });
  const swirl = "M100 28 C 150 28 168 78 134 100 C 108 117 86 108 88 90 C 90 72 112 72 116 84";
  return (
    <div style={{ width: size, height: size, position: "relative" }} aria-hidden={children ? undefined : true}>
      <style>{`
        @keyframes aurora-spin-${uid} { to { transform: rotate(360deg); } }
        @keyframes aurora-breathe-${uid} { 0%,100% { opacity: .65; transform: scale(1) } 50% { opacity: 1; transform: scale(1.07) } }
        @keyframes aurora-twinkle-${uid} { 0%,100% { opacity: .2 } 50% { opacity: 1 } }
        @media (prefers-reduced-motion: reduce) { .aurora-anim-${uid}, .aurora-anim-${uid} * { animation: none !important; } }
      `}</style>
      <div className={`aurora-anim-${uid}`} style={{ position: "absolute", inset: 0, transform: `scale(${boost})`, transition: "transform .12s ease-out" }}>
        {/* smoky halo */}
        <div style={{ position: "absolute", inset: "-28%", borderRadius: "50%", background: "radial-gradient(circle, rgba(124,58,237,.5) 0%, rgba(59,130,246,.28) 42%, transparent 70%)", filter: `blur(${small ? 8 : 22}px)`, animation: `aurora-breathe-${uid} ${3.4 * speed}s ease-in-out infinite` }} />
        <svg viewBox="0 0 200 200" width={size} height={size} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
          <defs>
            <clipPath id={`c${uid}`}><circle cx="100" cy="100" r="86" /></clipPath>
            <radialGradient id={`g${uid}`} cx="50%" cy="50%" r="55%">
              <stop offset="0%" stopColor="#2a1160" /><stop offset="60%" stopColor="#14083a" /><stop offset="100%" stopColor="#070318" />
            </radialGradient>
            <linearGradient id={`s${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#e9d5ff" /><stop offset="45%" stopColor="#a855f7" /><stop offset="100%" stopColor="#6366f1" />
            </linearGradient>
            <linearGradient id={`r${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#7dd3fc" stopOpacity=".55" /><stop offset="55%" stopColor="#3b82f6" /><stop offset="100%" stopColor="#67e8f9" />
            </linearGradient>
            <radialGradient id={`h${uid}`} cx="30%" cy="22%" r="40%">
              <stop offset="0%" stopColor="#fff" stopOpacity=".55" /><stop offset="100%" stopColor="#fff" stopOpacity="0" />
            </radialGradient>
            <filter id={`b${uid}`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation={small ? 2 : 4} /></filter>
            <filter id={`bs${uid}`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.2" /></filter>
          </defs>

          {/* sphere body */}
          <circle cx="100" cy="100" r="86" fill={`url(#g${uid})`} />
          <g clipPath={`url(#c${uid})`}>
            {/* plasma swirl: two interlocking S-curves, glowing then crisp */}
            <g style={spin(18)}>
              <g filter={`url(#b${uid})`} opacity=".9">
                <path d={swirl} fill="none" stroke={`url(#s${uid})`} strokeWidth="26" strokeLinecap="round" />
                <path d={swirl} transform="rotate(180 100 100)" fill="none" stroke={`url(#s${uid})`} strokeWidth="26" strokeLinecap="round" />
              </g>
              <path d={swirl} fill="none" stroke="#f5e9ff" strokeOpacity=".75" strokeWidth="3" strokeLinecap="round" />
              <path d={swirl} transform="rotate(180 100 100)" fill="none" stroke="#f5e9ff" strokeOpacity=".75" strokeWidth="3" strokeLinecap="round" />
              <path d={swirl} transform="rotate(90 100 100) scale(.8) translate(25 25)" fill="none" stroke="#c084fc" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" />
              <path d={swirl} transform="rotate(270 100 100) scale(.8) translate(25 25)" fill="none" stroke="#c084fc" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" />
            </g>
            {/* circuit rings */}
            <g style={spin(40, true)} opacity=".8">
              <circle cx="100" cy="100" r="70" fill="none" stroke="#a5b4fc" strokeWidth=".9" strokeDasharray="3 5 14 6" />
              <circle cx="100" cy="100" r="58" fill="none" stroke="#c4b5fd" strokeWidth=".7" strokeDasharray="1 4 22 8" />
              {[[100, 30], [170, 100], [48, 150], [150, 152]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.4" fill="#e0e7ff" />)}
            </g>
            <g style={spin(28)} opacity=".7">
              <circle cx="100" cy="100" r="78" fill="none" stroke="#818cf8" strokeWidth=".8" strokeDasharray="10 4 2 4" />
              <circle cx="100" cy="100" r="46" fill="none" stroke="#a78bfa" strokeWidth=".8" strokeDasharray="2 6" />
              {[[100, 22], [30, 100], [100, 178]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="3" fill="none" stroke="#e0e7ff" strokeWidth="1" />)}
            </g>
            {/* sparkles */}
            {[[60, 64, 0], [142, 58, 0.7], [70, 138, 1.4], [138, 132, 2.1], [112, 100, 0.4]].map(([x, y, d]) => (
              <circle key={`${x}${y}`} cx={x} cy={y} r="1.4" fill="#fff" style={{ animation: `aurora-twinkle-${uid} ${2.4 * speed}s ease-in-out ${d}s infinite` }} />
            ))}
            {/* inner shading + glass reflection */}
            <circle cx="100" cy="100" r="86" fill="none" stroke="#000" strokeOpacity=".45" strokeWidth="14" filter={`url(#b${uid})`} />
            <circle cx="100" cy="100" r="86" fill={`url(#h${uid})`} />
          </g>

          {/* glass rim: blue glow, bright edge, bright flare on the right */}
          <circle cx="100" cy="100" r="88" fill="none" stroke="#3b82f6" strokeWidth="6" opacity=".7" filter={`url(#b${uid})`} />
          <circle cx="100" cy="100" r="87" fill="none" stroke={`url(#r${uid})`} strokeWidth="2.6" />
          <circle cx="100" cy="100" r="92" fill="none" stroke="#7dd3fc" strokeOpacity=".35" strokeWidth="1" />
          <path d="M184 78 A 88 88 0 0 1 184 122" fill="none" stroke="#bae6fd" strokeWidth="3.4" strokeLinecap="round" filter={`url(#bs${uid})`} />
          {/* specular highlight, top-left */}
          <path d="M40 78 A 70 70 0 0 1 96 30" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="5" strokeLinecap="round" filter={`url(#bs${uid})`} />
          <path d="M52 66 A 56 56 0 0 1 86 42" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </div>
      {children && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{children}</div>}
    </div>
  );
};
export default AuroraAura;
