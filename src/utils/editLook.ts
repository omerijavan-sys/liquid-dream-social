/**
 * The post editor's crop, rotate, light and text tools, shared by the live preview and the final export,
 * so what you see while editing is exactly what gets posted.
 */

export type Aspect = "original" | "1:1" | "4:5" | "16:9" | "9:16";
export const ASPECTS: { id: Aspect; label: string; ratio: number | null }[] = [
  { id: "original", label: "Original", ratio: null },
  { id: "1:1", label: "Square", ratio: 1 },
  { id: "4:5", label: "Portrait 4:5", ratio: 4 / 5 },
  { id: "16:9", label: "Wide 16:9", ratio: 16 / 9 },
  { id: "9:16", label: "Tall 9:16", ratio: 9 / 16 },
];
/** Shapes each kind of post can take: reels and stories are full-screen, so only the original or 9:16. */
export const aspectsFor = (mode: "post" | "reel" | "story"): Aspect[] => (mode === "post" ? ["original", "1:1", "4:5", "16:9"] : ["original", "9:16"]);

export type Look = {
  aspect: Aspect;
  /** 1 = just fills the frame, up to 4. */
  zoom: number;
  /** Offset of the frame's centre from the picture's centre, in source pixels. */
  panX: number;
  panY: number;
  /** Quarter turns, clockwise. */
  turns: 0 | 1 | 2 | 3;
  /** Fine rotation in degrees, -15 to 15. */
  straighten: number;
  flip: boolean;
  /** -1 cool … 1 warm. */
  warmth: number;
  /** 0 … 1: lifts the blacks for a faded film look. */
  fade: number;
  /** 0 … 1: darkens the corners. */
  vignette: number;
  /** -1 … 1, photos only. */
  highlights: number;
  /** -1 … 1, photos only. */
  shadows: number;
  /** 0 … 1, photos only. */
  sharpen: number;
};
export const PLAIN_LOOK: Look = { aspect: "original", zoom: 1, panX: 0, panY: 0, turns: 0, straighten: 0, flip: false, warmth: 0, fade: 0, vignette: 0, highlights: 0, shadows: 0, sharpen: 0 };

export type OverlayFont = "sans" | "serif" | "mono" | "script";
export type OverlayStyle = "plain" | "box" | "outline";
/** A line of text or an emoji sticker placed on the picture. Position and size are fractions of the frame. */
export type TextOverlay = { id: string; text: string; x: number; y: number; size: number; color: string; font: OverlayFont; style: OverlayStyle; emoji?: boolean };

export const FONT_STACK: Record<OverlayFont, string> = {
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'SF Mono', Menlo, monospace",
  script: "'Brush Script MT', 'Segoe Script', cursive",
};
export const overlayFont = (o: TextOverlay, px: number) => `${o.emoji ? 400 : 700} ${px}px ${o.emoji ? "'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif" : FONT_STACK[o.font]}`;

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
/** Changes the shape, angle or framing (needs a re-render of the picture itself). */
export const changesFrame = (l: Look) => l.aspect !== "original" || !near(l.zoom, 1) || !near(l.panX, 0) || !near(l.panY, 0) || l.turns !== 0 || !near(l.straighten, 0) || l.flip;
/** Light changes drawn on top (work for photos and videos). */
export const changesTone = (l: Look) => !near(l.warmth, 0) || !near(l.fade, 0) || !near(l.vignette, 0);
/** Pixel-by-pixel changes, photos only. */
export const changesPixels = (l: Look) => !near(l.highlights, 0) || !near(l.shadows, 0) || !near(l.sharpen, 0);
export const isPlain = (l: Look) => !changesFrame(l) && !changesTone(l) && !changesPixels(l);

const rad = (l: Look) => ((l.turns * 90 + l.straighten) * Math.PI) / 180;

/** Width/height of the finished picture, before any size cap: the chosen shape, or the source turned by quarter turns. */
export function frameRatio(l: Look, sw: number, sh: number): number {
  const a = ASPECTS.find((x) => x.id === l.aspect)?.ratio;
  if (a) return a;
  return l.turns % 2 ? sh / sw : sw / sh;
}

/** Output size with the longest side capped and both sides even (video encoders need even sizes). */
export function outputSize(l: Look, sw: number, sh: number, maxSide: number): { w: number; h: number } {
  const r = frameRatio(l, sw, sh);
  // the source's own pixels across the frame's long side, so a small photo isn't blown up
  const srcLong = Math.max(sw, sh);
  const long = Math.min(maxSide, srcLong);
  let w = r >= 1 ? long : long * r;
  let h = r >= 1 ? long / r : long;
  w = Math.max(2, Math.round(w / 2) * 2);
  h = Math.max(2, Math.round(h / 2) * 2);
  return { w, h };
}

/**
 * How much the source is scaled to fill a W×H frame at this angle and zoom, and the furthest it may be dragged
 * (in source pixels) before an empty corner would show.
 */
export function fit(l: Look, sw: number, sh: number, W: number, H: number) {
  const t = rad(l), c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t));
  // the frame, turned back into the picture's own axes, must fit inside the picture
  const bw = W * c + H * s, bh = W * s + H * c;
  const base = Math.max(bw / sw, bh / sh);
  const scale = base * l.zoom;
  const maxX = Math.max(0, (sw - bw / scale) / 2);
  const maxY = Math.max(0, (sh - bh / scale) / 2);
  return { scale, maxX, maxY };
}

export const clampPan = (l: Look, sw: number, sh: number, W: number, H: number): Look => {
  const { maxX, maxY } = fit(l, sw, sh, W, H);
  return { ...l, panX: Math.max(-maxX, Math.min(maxX, l.panX)), panY: Math.max(-maxY, Math.min(maxY, l.panY)) };
};

/** Turns a finger drag on screen (in frame pixels) into a new pan, following the picture's angle and mirror. */
export function dragPan(l: Look, sw: number, sh: number, W: number, H: number, dx: number, dy: number): Look {
  const { scale } = fit(l, sw, sh, W, H);
  const t = rad(l);
  // undo the rotation, then the mirror, then the scale
  let ux = dx * Math.cos(-t) - dy * Math.sin(-t);
  const uy = dx * Math.sin(-t) + dy * Math.cos(-t);
  if (l.flip) ux = -ux;
  return clampPan({ ...l, panX: l.panX - ux / scale, panY: l.panY - uy / scale }, sw, sh, W, H);
}

/** Draws the source into a W×H frame with the crop, angle, colour filter and light changes. */
export function paintLook(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, W: number, H: number, l: Look, css: string, opts: { pixels?: boolean } = {}) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.filter = "none";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const { scale } = fit(l, sw, sh, W, H);
  ctx.translate(W / 2, H / 2);
  ctx.rotate(rad(l));
  if (l.flip) ctx.scale(-1, 1);
  ctx.scale(scale, scale);
  ctx.translate(-(sw / 2 + l.panX), -(sh / 2 + l.panY));
  ctx.filter = css && css !== "none" ? css : "none";
  ctx.drawImage(src, 0, 0, sw, sh);
  ctx.restore();
  if (opts.pixels && changesPixels(l)) applyPixels(ctx, W, H, l);
  paintTone(ctx, W, H, l);
}

/** Warmth, fade and vignette, drawn over the picture (cheap enough for every video frame). */
export function paintTone(ctx: CanvasRenderingContext2D, W: number, H: number, l: Look) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = "none";
  if (!near(l.warmth, 0)) {
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = Math.min(1, Math.abs(l.warmth)) * 0.55;
    ctx.fillStyle = l.warmth > 0 ? "#ff9a3c" : "#3c8cff";
    ctx.fillRect(0, 0, W, H);
  }
  if (!near(l.fade, 0)) {
    // "lighten" only lifts pixels darker than the grey, so blacks turn soft and the rest stays
    ctx.globalCompositeOperation = "lighten";
    ctx.globalAlpha = 1;
    const g = Math.round(Math.min(1, l.fade) * 80);
    ctx.fillStyle = `rgb(${g},${g},${g})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (!near(l.vignette, 0)) {
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    const r = Math.hypot(W, H) / 2;
    const grad = ctx.createRadialGradient(W / 2, H / 2, r * 0.35, W / 2, H / 2, r);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${Math.min(1, l.vignette) * 0.75})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

/** Highlights, shadows and sharpening, worked out pixel by pixel. */
export function applyPixels(ctx: CanvasRenderingContext2D, W: number, H: number, l: Look) {
  let img: ImageData;
  try { img = ctx.getImageData(0, 0, W, H); } catch { return; }
  const d = img.data, hi = l.highlights, sh = l.shadows;
  if (!near(hi, 0) || !near(sh, 0)) {
    // a lookup table on brightness: shadows move the dark half, highlights the bright half
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = i / 255;
      const wS = Math.max(0, 1 - x * 2), wH = Math.max(0, x * 2 - 1);
      const y = x + sh * 0.35 * wS * (1 - x) + hi * 0.35 * wH * (hi > 0 ? 1 - x : x);
      lut[i] = Math.max(0, Math.min(1, y)) * 255;
    }
    for (let p = 0; p < d.length; p += 4) {
      const lum = (d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114) | 0;
      const k = lum > 0 ? lut[lum] / lum : 1;
      d[p] = Math.min(255, d[p] * k); d[p + 1] = Math.min(255, d[p + 1] * k); d[p + 2] = Math.min(255, d[p + 2] * k);
    }
  }
  if (!near(l.sharpen, 0) && W > 2 && H > 2) {
    const a = Math.min(1, l.sharpen) * 0.8;
    const src = new Uint8ClampedArray(d);
    const row = W * 4;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const p = y * row + x * 4;
        for (let ch = 0; ch < 3; ch++) {
          const c = src[p + ch];
          const blur = (src[p + ch - 4] + src[p + ch + 4] + src[p + ch - row] + src[p + ch + row]) / 4;
          d[p + ch] = c + a * (c - blur);
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Draws text and stickers onto a finished W×H frame. */
export function paintOverlays(ctx: CanvasRenderingContext2D, W: number, H: number, list: TextOverlay[]) {
  if (!list.length) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = "none";
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const o of list) {
    const px = Math.max(8, o.size * W);
    ctx.font = overlayFont(o, px);
    const lines = (o.text || "").split("\n");
    const lh = px * 1.2;
    const cx = o.x * W, cy = o.y * H;
    const top = cy - ((lines.length - 1) * lh) / 2;
    if (o.style === "box" && !o.emoji) {
      const wMax = Math.max(...lines.map((s) => ctx.measureText(s).width));
      const padX = px * 0.35, padY = px * 0.2;
      ctx.fillStyle = o.color.toLowerCase() === "#ffffff" ? "rgba(0,0,0,0.72)" : "rgba(255,255,255,0.92)";
      roundRect(ctx, cx - wMax / 2 - padX, top - lh / 2 - padY, wMax + padX * 2, lh * lines.length + padY * 2, px * 0.3);
      ctx.fill();
    }
    lines.forEach((s, i) => {
      const y = top + i * lh;
      if (o.style === "outline" && !o.emoji) {
        ctx.lineJoin = "round";
        ctx.lineWidth = px * 0.14;
        ctx.strokeStyle = o.color.toLowerCase() === "#000000" ? "#ffffff" : "#000000";
        ctx.strokeText(s, cx, y);
      } else if (o.style === "plain" && !o.emoji) {
        ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = px * 0.18; ctx.shadowOffsetY = px * 0.04;
      }
      ctx.fillStyle = o.color;
      ctx.fillText(s, cx, y);
      ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    });
  }
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

const loadImage = (url: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Couldn't read a photo")); i.src = url; });

/** The finished photo: crop, angle, filter, light, text and stickers, as a JPEG up to 2160 pixels on its long side. */
export async function bakeEditedImage(src: File, l: Look, css: string, overlays: TextOverlay[]): Promise<File> {
  const url = URL.createObjectURL(src);
  try {
    const img = await loadImage(url);
    const sw = img.naturalWidth, sh = img.naturalHeight;
    const { w, h } = outputSize(l, sw, sh, 2160);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("This device can't edit photos in the app.");
    paintLook(ctx, img, sw, sh, w, h, clampPan(l, sw, sh, w, h), css, { pixels: true });
    paintOverlays(ctx, w, h, overlays);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.92));
    if (!blob) throw new Error("Could not prepare your photo.");
    return new File([blob], `edited-${Date.now()}.jpg`, { type: "image/jpeg" });
  } finally { URL.revokeObjectURL(url); }
}

/** Seconds into the edited video for a moment picked on the original clip (trims and cuts move it earlier). */
export function editedTime(ranges: [number, number][], sourceAt: number): number {
  let t = 0;
  for (const [a, b] of ranges) {
    if (sourceAt < a) return t;
    if (sourceAt <= b) return t + (sourceAt - a);
    t += b - a;
  }
  return Math.max(0, t - 0.05);
}
