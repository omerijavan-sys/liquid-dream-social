import { type Rect } from "@/features/reels/remix";

export type LayoutTemplate = "two-across" | "two-down" | "three-down" | "four";

export const LAYOUT_TEMPLATES: { id: LayoutTemplate; label: string; cells: number }[] = [
  { id: "two-across", label: "2 side by side", cells: 2 },
  { id: "two-down", label: "2 stacked", cells: 2 },
  { id: "three-down", label: "3 stacked", cells: 3 },
  { id: "four", label: "4 squares", cells: 4 },
];

export const STORY_W = 1080;
export const STORY_H = 1920;

/** The cells of a Layout, as rectangles on a w x h canvas with `gap` pixels between them. */
export const layoutCells = (t: LayoutTemplate, w = STORY_W, h = STORY_H, gap = 8): Rect[] => {
  const cols = t === "two-across" ? 2 : t === "four" ? 2 : 1;
  const rows = t === "two-across" ? 1 : t === "two-down" ? 2 : t === "three-down" ? 3 : 2;
  const cw = (w - gap * (cols - 1)) / cols;
  const ch = (h - gap * (rows - 1)) / rows;
  const out: Rect[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: c * (cw + gap), y: r * (ch + gap), w: cw, h: ch });
  return out;
};

export const cellCount = (t: LayoutTemplate): number => LAYOUT_TEMPLATES.find(x => x.id === t)?.cells ?? 0;

/**
 * Frame order for a Boomerang: forward, then back to the start without showing either end twice,
 * so the loop never stutters. 5 frames -> 0 1 2 3 4 3 2 1.
 */
export const boomerangOrder = (frames: number): number[] => {
  if (frames <= 0) return [];
  if (frames === 1) return [0];
  const forward = Array.from({ length: frames }, (_, i) => i);
  const back = Array.from({ length: frames - 2 }, (_, i) => frames - 2 - i);
  return [...forward, ...back];
};

/** Frame order for the finished clip: the loop repeated, so a story (which plays once) still reads as a loop. */
export const boomerangPlayback = (frames: number, loops = 3): number[] => {
  const one = boomerangOrder(frames);
  return Array.from({ length: loops }, () => one).flat();
};

export const BOOMERANG_FRAMES = 12;
/** Time between captured frames, and between frames when the clip is rendered. */
export const BOOMERANG_CAPTURE_MS = 90;
export const BOOMERANG_PLAY_MS = 70;
