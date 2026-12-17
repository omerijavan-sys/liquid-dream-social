/** Pure maths for the photo cropper: where the photo sits inside a fixed frame, and which part of it to keep. */

export type CropView = { zoom: number; x: number; y: number };
export type Size = { w: number; h: number };

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;

/** Scale that makes the photo just cover the frame (zoom 1). */
export const baseScale = (img: Size, frame: Size) => Math.max(frame.w / img.w, frame.h / img.h);

/** Real scale (frame pixels per photo pixel) for a zoom level. */
export const scaleFor = (img: Size, frame: Size, zoom: number) => baseScale(img, frame) * zoom;

/** Keeps the photo covering the whole frame: no empty edges. x / y are the photo's top-left corner inside the frame. */
export function clampView(img: Size, frame: Size, view: CropView): CropView {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom));
  const s = scaleFor(img, frame, zoom);
  const minX = frame.w - img.w * s, minY = frame.h - img.h * s;
  return { zoom, x: Math.min(0, Math.max(minX, view.x)), y: Math.min(0, Math.max(minY, view.y)) };
}

/** The starting view: photo centred at zoom 1. */
export const centeredView = (img: Size, frame: Size): CropView => clampView(img, frame, {
  zoom: 1,
  x: (frame.w - img.w * baseScale(img, frame)) / 2,
  y: (frame.h - img.h * baseScale(img, frame)) / 2,
});

/** Changes the zoom while keeping the point under `anchor` (frame pixels, default the centre) where it is. */
export function zoomView(img: Size, frame: Size, view: CropView, zoom: number, anchor: { x: number; y: number } = { x: frame.w / 2, y: frame.h / 2 }): CropView {
  const before = scaleFor(img, frame, view.zoom);
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  const after = scaleFor(img, frame, next);
  // The photo point under the anchor before the change must still be under it after.
  const px = (anchor.x - view.x) / before, py = (anchor.y - view.y) / before;
  return clampView(img, frame, { zoom: next, x: anchor.x - px * after, y: anchor.y - py * after });
}

/** The part of the photo (in photo pixels) that is inside the frame. */
export function cropRect(img: Size, frame: Size, view: CropView) {
  const v = clampView(img, frame, view);
  const s = scaleFor(img, frame, v.zoom);
  return { sx: -v.x / s, sy: -v.y / s, sw: frame.w / s, sh: frame.h / s };
}
