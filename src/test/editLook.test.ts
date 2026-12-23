import { describe, expect, it } from "vitest";
import { PLAIN_LOOK, clampPan, dragPan, editedTime, fit, isPlain, outputSize } from "@/utils/editLook";

const L = PLAIN_LOOK;

describe("post editor crop maths", () => {
  it("fills a square frame from a 4:3 photo and lets it slide sideways only", () => {
    const f = fit({ ...L, aspect: "1:1" }, 4000, 3000, 1000, 1000);
    expect(f.scale).toBeCloseTo(1 / 3);
    expect(f.maxX).toBeCloseTo(500);
    expect(f.maxY).toBeCloseTo(0);
  });
  it("never drags past the edge of the picture", () => {
    const p = clampPan({ ...L, aspect: "1:1", panX: 9999, panY: -9999 }, 4000, 3000, 1000, 1000);
    expect(p.panX).toBeCloseTo(500);
    expect(p.panY).toBeCloseTo(0);
  });
  it("moves the picture with the finger, mirrored pictures too", () => {
    expect(dragPan({ ...L, aspect: "1:1" }, 4000, 3000, 1000, 1000, 100, 0).panX).toBeCloseTo(-300);
    expect(dragPan({ ...L, aspect: "1:1", flip: true }, 4000, 3000, 1000, 1000, 100, 0).panX).toBeCloseTo(300);
  });
  it("zooms in a little when straightened so no empty corner shows", () => {
    expect(fit({ ...L, straighten: 10 }, 4000, 3000, 1000, 750).scale).toBeGreaterThan(fit(L, 4000, 3000, 1000, 750).scale);
  });
  it("sizes the finished file by shape, with even sides and no upscaling", () => {
    expect(outputSize({ ...L, aspect: "4:5" }, 4000, 3000, 2160)).toEqual({ w: 1728, h: 2160 });
    expect(outputSize({ ...L, turns: 1 }, 4000, 3000, 2160)).toEqual({ w: 1620, h: 2160 });
    expect(outputSize(L, 720, 1280, 1280)).toEqual({ w: 720, h: 1280 });
  });
  it("finds a cover moment in the trimmed video", () => {
    expect(editedTime([[2, 5], [8, 10]], 9)).toBeCloseTo(4);
    expect(editedTime([[2, 5]], 1)).toBe(0);
  });
  it("treats an untouched look as plain", () => {
    expect(isPlain(L)).toBe(true);
    expect(isPlain({ ...L, warmth: 0.2 })).toBe(false);
  });
});
