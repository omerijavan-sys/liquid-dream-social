export type RemixMode = "side_by_side" | "sequence";

/** Remixes are recorded on a 9:16 canvas, like a normal reel. */
export const REMIX_W = 720;
export const REMIX_H = 1280;
export const MAX_REMIX_SECONDS = 90;

export type Rect = { x: number; y: number; w: number; h: number };
export type Placement = { role: "source" | "camera"; dest: Rect };

/** The part of a source (sw x sh) to copy so it fills a dw x dh box with no stretching ("object-fit: cover"). */
export const coverCrop = (sw: number, sh: number, dw: number, dh: number): Rect => {
  if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return { x: 0, y: 0, w: Math.max(sw, 0), h: Math.max(sh, 0) };
  const want = dw / dh;
  const have = sw / sh;
  if (have > want) {
    const w = sh * want;
    return { x: (sw - w) / 2, y: 0, w, h: sh };
  }
  const h = sw / want;
  return { x: 0, y: (sh - h) / 2, w: sw, h };
};

/**
 * What goes where on the recording canvas.
 * - side_by_side: the original on the left, you on the right, for as long as the original plays.
 * - sequence: the original plays full screen with you in a small corner window, then you take over the whole screen.
 */
export const remixPlacements = (mode: RemixMode, sourceEnded: boolean, w = REMIX_W, h = REMIX_H): Placement[] => {
  if (mode === "side_by_side") {
    const half = w / 2;
    return [
      { role: "source", dest: { x: 0, y: 0, w: half, h } },
      { role: "camera", dest: { x: half, y: 0, w: half, h } },
    ];
  }
  if (sourceEnded) return [{ role: "camera", dest: { x: 0, y: 0, w, h } }];
  const pw = Math.round(w * 0.3);
  const ph = Math.round(pw * (16 / 9));
  const margin = Math.round(w * 0.04);
  return [
    { role: "source", dest: { x: 0, y: 0, w, h } },
    { role: "camera", dest: { x: w - pw - margin, y: h - ph - margin * 4, w: pw, h: ph } },
  ];
};

type RemixableReel = { user_id: string; video_url?: string | null; allow_remix?: boolean | null };

/** Remix is on unless the creator turned it off (older reels have no setting, so they count as on). You can always remix your own. */
export const canRemixReel = (reel: RemixableReel | null | undefined, viewerId: string | undefined): boolean => {
  if (!reel?.video_url || !viewerId) return false;
  return reel.user_id === viewerId || reel.allow_remix !== false;
};

/** "Remixed from @name", or null when the reel isn't a remix. */
export const remixCreditLabel = (reel: { remix_credit_user?: string | null }, creditName: string | null | undefined): string | null =>
  reel.remix_credit_user ? `Remixed from @${creditName || "creator"}` : null;
