import { Plus, Trash2 } from "lucide-react";
import type { OverlayFont, OverlayStyle, TextOverlay } from "@/utils/editLook";

const COLORS = ["#ffffff", "#000000", "#ff3b6b", "#ffb020", "#ffe14d", "#3ddc84", "#38bdf8", "#a78bfa"];
const FONTS: { id: OverlayFont; label: string }[] = [{ id: "sans", label: "Classic" }, { id: "serif", label: "Serif" }, { id: "mono", label: "Typewriter" }, { id: "script", label: "Script" }];
const STYLES: { id: OverlayStyle; label: string }[] = [{ id: "plain", label: "Plain" }, { id: "box", label: "Box" }, { id: "outline", label: "Outline" }];
const STICKERS = ["❤️", "🔥", "✨", "😎", "💯", "🎉", "⭐", "🌟", "💫", "🚀", "🌈", "💖", "😂", "🥳", "👑", "🇰🇪", "📍", "🎶", "☀️", "🌙"];
const MAX = 12;

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Add, style and remove text and stickers. Each one is dragged into place on the picture itself. */
const TextPanel = ({ value, selected, onChange, onSelect }: { value: TextOverlay[]; selected: string | null; onChange: (v: TextOverlay[]) => void; onSelect: (id: string | null) => void }) => {
  const sel = value.find((o) => o.id === selected) ?? null;
  const set = (p: Partial<TextOverlay>) => sel && onChange(value.map((o) => (o.id === sel.id ? { ...o, ...p } : o)));
  const add = (o: Omit<TextOverlay, "id" | "x" | "y">) => {
    if (value.length >= MAX) return;
    // new items step down a little so they don't land on top of each other
    const made: TextOverlay = { ...o, id: newId(), x: 0.5, y: Math.min(0.85, 0.4 + (value.length % 5) * 0.09) };
    onChange([...value, made]);
    onSelect(made.id);
  };
  const chip = (on: boolean) => `shrink-0 rounded-full px-3 py-1 text-[11px] font-medium ${on ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground"}`;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <button type="button" disabled={value.length >= MAX} onClick={() => add({ text: "Your text", size: 0.08, color: "#ffffff", font: "sans", style: "plain" })}
          className="flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Add text</button>
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto scrollbar-none">
          {STICKERS.map((s) => (
            <button key={s} type="button" disabled={value.length >= MAX} onClick={() => add({ text: s, size: 0.14, color: "#ffffff", font: "sans", style: "plain", emoji: true })}
              aria-label={`Add sticker ${s}`} className="shrink-0 rounded-lg px-1 text-2xl leading-8 active:scale-90 disabled:opacity-40">{s}</button>
          ))}
        </div>
      </div>
      {sel ? (
        <div className="liquid-glass space-y-2 rounded-2xl p-3">
          {!sel.emoji && (
            <textarea value={sel.text} onChange={(e) => set({ text: e.target.value.slice(0, 120) })} rows={2} aria-label="Text on the picture"
              className="w-full resize-none rounded-xl bg-secondary/60 px-3 py-2 text-sm outline-none" />
          )}
          {!sel.emoji && (
            <>
              <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
                {COLORS.map((c) => (
                  <button key={c} type="button" onClick={() => set({ color: c })} aria-label={`Colour ${c}`} aria-pressed={sel.color === c}
                    className={`h-7 w-7 shrink-0 rounded-full border border-white/30 ${sel.color === c ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}`} style={{ background: c }} />
                ))}
              </div>
              <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
                {FONTS.map((f) => <button key={f.id} type="button" onClick={() => set({ font: f.id })} className={chip(sel.font === f.id)}>{f.label}</button>)}
                <span className="w-2 shrink-0" />
                {STYLES.map((s) => <button key={s.id} type="button" onClick={() => set({ style: s.id })} className={chip(sel.style === s.id)}>{s.label}</button>)}
              </div>
            </>
          )}
          <label className="flex items-center gap-3 text-xs text-muted-foreground"><span className="w-10">Size</span>
            <input type="range" min={sel.emoji ? 0.06 : 0.03} max={sel.emoji ? 0.4 : 0.2} step={0.005} value={sel.size} onChange={(e) => set({ size: Number(e.target.value) })} className="flex-1 accent-[hsl(var(--primary))]" />
          </label>
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => onSelect(null)} className="text-xs font-semibold text-primary">Done</button>
            <button type="button" onClick={() => { onChange(value.filter((o) => o.id !== sel.id)); onSelect(null); }} className="flex items-center gap-1 text-xs font-semibold text-destructive"><Trash2 className="h-3.5 w-3.5" />Remove</button>
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">{value.length ? "Drag text or a sticker to move it, and tap it to change it." : "Add text or a sticker, then drag it where you want it."}{value.length >= MAX ? ` Up to ${MAX} per photo or video.` : ""}</p>
      )}
    </div>
  );
};
export default TextPanel;
