import { useRef } from "react";

/**
 * Text on a story, like Instagram: words you type, in a colour, plain or on a highlight, placed anywhere by dragging.
 * x and y are the text's centre as a fraction of the story (0–1).
 */
export type StoryText = { text: string; x: number; y: number; color: string; bg: boolean; size: "s" | "m" | "l" };
export const TEXT_COLORS = ["#ffffff", "#000000", "#ff3b5c", "#ffb800", "#2ecc71", "#0866ff", "#a855f7"];
export const MAX_TEXTS = 5;

const clamp = (v: number) => Math.min(0.92, Math.max(0.08, Number.isFinite(v) ? v : 0.5));
const SIZES = { s: "text-lg", m: "text-2xl", l: "text-4xl" } as const;

/** Keeps only what can be saved: up to 5 texts of up to 120 characters, known colours and sizes. */
export const cleanStoryTexts = (list: StoryText[] | null | undefined): StoryText[] | null => {
  const out = (list ?? [])
    .map((t) => ({ text: String(t.text ?? "").trim().slice(0, 120), x: clamp(t.x), y: clamp(t.y), color: TEXT_COLORS.includes(t.color) ? t.color : "#ffffff", bg: !!t.bg, size: (["s", "m", "l"] as const).includes(t.size) ? t.size : "m" }))
    .filter((t) => t.text)
    .slice(0, MAX_TEXTS);
  return out.length ? out : null;
};

/** Readable on any picture: highlighted text gets a contrasting fill, plain text a soft shadow. */
const look = (t: StoryText) => t.bg
  ? { background: t.color, color: t.color === "#ffffff" || t.color === "#ffb800" ? "#000" : "#fff" }
  : { color: t.color, textShadow: t.color === "#000000" ? "0 1px 6px rgba(255,255,255,0.6)" : "0 2px 10px rgba(0,0,0,0.6)" };

const Face = ({ t }: { t: StoryText }) => (
  <span className={`inline-block max-w-[80vw] whitespace-pre-wrap break-words rounded-lg px-2 py-0.5 text-center font-extrabold leading-tight ${SIZES[t.size]}`} style={look(t)}>{t.text}</span>
);

/** In the story viewer. */
export const StoryTextsView = ({ texts }: { texts: StoryText[] | null | undefined }) => (
  <>
    {(texts ?? []).map((t, i) => (
      <div key={i} className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2" style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }}><Face t={t} /></div>
    ))}
  </>
);

/** In the story editor: drag to move, tap to edit. */
export const DraggableStoryText = ({ t, onMove, onTap }: { t: StoryText; onMove: (x: number, y: number) => void; onTap: () => void }) => {
  const drag = useRef<{ id: number; moved: boolean; sx: number; sy: number } | null>(null);
  return (
    <div role="button" tabIndex={0} aria-label={`Text "${t.text}": drag to move, tap to edit`}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTap(); } }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); drag.current = { id: e.pointerId, moved: false, sx: e.clientX, sy: e.clientY }; }}
      onPointerMove={(e) => {
        const d = drag.current; if (!d || d.id !== e.pointerId) return;
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
        d.moved = true;
        const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
        onMove(clamp((e.clientX - box.left) / box.width), clamp((e.clientY - box.top) / box.height));
      }}
      onPointerUp={() => { const d = drag.current; drag.current = null; if (d && !d.moved) onTap(); }}
      onPointerCancel={() => { drag.current = null; }}
      className="absolute z-20 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none select-none"
      style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }}>
      <Face t={t} />
    </div>
  );
};
