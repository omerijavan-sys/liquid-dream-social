import { describe, expect, it } from "vitest";
import { centeredView, clampView, cropRect, zoomView } from "@/features/profile/cropMath";

const img = { w: 4000, h: 3000 };
const square = { w: 300, h: 300 };
const wide = { w: 320, h: 180 };

describe("photo cropper maths", () => {
  it("starts centred and covering the frame", () => {
    const v = centeredView(img, square);
    expect(v.zoom).toBe(1);
    const r = cropRect(img, square, v);
    // A 4:3 photo in a square frame shows the middle 3000x3000.
    expect(r.sw).toBeCloseTo(3000);
    expect(r.sh).toBeCloseTo(3000);
    expect(r.sx).toBeCloseTo(500);
    expect(r.sy).toBeCloseTo(0);
  });

  it("never lets the photo leave an empty edge", () => {
    const v = clampView(img, square, { zoom: 1, x: 999, y: -999 });
    const r = cropRect(img, square, v);
    expect(r.sx).toBeGreaterThanOrEqual(0);
    expect(r.sx + r.sw).toBeLessThanOrEqual(img.w + 1e-6);
    expect(r.sy).toBeGreaterThanOrEqual(0);
    expect(r.sy + r.sh).toBeLessThanOrEqual(img.h + 1e-6);
  });

  it("zooming in shows a smaller part and keeps the centre point", () => {
    const start = centeredView(img, square);
    const before = cropRect(img, square, start);
    const zoomed = zoomView(img, square, start, 2);
    const after = cropRect(img, square, zoomed);
    expect(after.sw).toBeCloseTo(before.sw / 2);
    expect(after.sx + after.sw / 2).toBeCloseTo(before.sx + before.sw / 2);
    expect(after.sy + after.sh / 2).toBeCloseTo(before.sy + before.sh / 2);
  });

  it("limits zoom to the allowed range", () => {
    const start = centeredView(img, wide);
    expect(zoomView(img, wide, start, 99).zoom).toBe(4);
    expect(zoomView(img, wide, start, 0.1).zoom).toBe(1);
  });

  it("keeps the crop in the frame's shape", () => {
    const r = cropRect(img, wide, zoomView(img, wide, centeredView(img, wide), 2.5));
    expect(r.sw / r.sh).toBeCloseTo(wide.w / wide.h);
  });

  it("handles a tall photo in a wide frame", () => {
    const tall = { w: 1000, h: 4000 };
    const r = cropRect(tall, wide, centeredView(tall, wide));
    expect(r.sw).toBeCloseTo(1000);
    expect(r.sy).toBeCloseTo((4000 - r.sh) / 2);
  });
});
