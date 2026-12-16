import { REMIX_H, REMIX_W, type Rect } from "./remix";

export type DualLayout = "pip" | "split";
export type DualPlacement = { cam: "front" | "back"; dest: Rect };

export const DUAL_W = REMIX_W;
export const DUAL_H = REMIX_H;
export const MAX_DUAL_SECONDS = 90;

/**
 * Where each camera is drawn on the 9:16 recording canvas.
 * - pip: one camera fills the screen, the other sits in a small window top right.
 * - split: one camera on top, the other below.
 * `swapped` trades their places (tap the small window to swap).
 */
export const dualPlacements = (layout: DualLayout, swapped: boolean, w = DUAL_W, h = DUAL_H): DualPlacement[] => {
  const main: "front" | "back" = swapped ? "front" : "back";
  const other: "front" | "back" = swapped ? "back" : "front";
  if (layout === "split") {
    return [
      { cam: main, dest: { x: 0, y: 0, w, h: h / 2 } },
      { cam: other, dest: { x: 0, y: h / 2, w, h: h / 2 } },
    ];
  }
  const pw = Math.round(w * 0.32);
  const ph = Math.round(pw * (4 / 3));
  const m = Math.round(w * 0.04);
  return [
    { cam: main, dest: { x: 0, y: 0, w, h } },
    { cam: other, dest: { x: w - pw - m, y: m * 2, w: pw, h: ph } },
  ];
};

/** The window to tap to swap cameras (null in split layout, where the whole half is the target). */
export const pipRect = (layout: DualLayout, w = DUAL_W, h = DUAL_H): Rect | null => (layout === "pip" ? dualPlacements("pip", false, w, h)[1].dest : null);

/** Whether a point (in canvas pixels) is inside a rect. */
export const hits = (r: Rect | null, x: number, y: number): boolean => !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** Plain-words reason for a camera that wouldn't open, so the person knows what to do. */
export const cameraErrorMessage = (err: unknown, second: boolean): string => {
  const name = (err as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "Allow camera and microphone access to use dual camera.";
  if (second) return "This phone can't use both cameras at once in the browser. You can still record with one camera.";
  return "Couldn't open the camera.";
};
