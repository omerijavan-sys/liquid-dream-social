import { describe, expect, it } from "vitest";
import { canRemixReel, coverCrop, remixCreditLabel, remixPlacements, REMIX_H, REMIX_W } from "@/features/reels/remix";

describe("remix layout", () => {
  it("crops a source to fill a box without stretching", () => {
    // a wide 1920x1080 video into a tall half-screen box keeps the middle strip
    const c = coverCrop(1920, 1080, 360, 1280);
    expect(c.h).toBe(1080);
    expect(c.w / c.h).toBeCloseTo(360 / 1280);
    expect(c.x).toBeCloseTo((1920 - c.w) / 2);
    // a tall source into a wider box keeps the middle band
    const t = coverCrop(1080, 1920, 720, 720);
    expect(t.w).toBe(1080);
    expect(t.h).toBe(1080);
    expect(t.y).toBe(420);
  });

  it("ignores empty sizes instead of dividing by zero", () => {
    expect(coverCrop(0, 0, 100, 100)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it("puts the original left and the camera right for side by side", () => {
    const [a, b] = remixPlacements("side_by_side", false);
    expect(a).toEqual({ role: "source", dest: { x: 0, y: 0, w: REMIX_W / 2, h: REMIX_H } });
    expect(b).toEqual({ role: "camera", dest: { x: REMIX_W / 2, y: 0, w: REMIX_W / 2, h: REMIX_H } });
  });

  it("plays the original first, then the camera full screen, for 'right after'", () => {
    const before = remixPlacements("sequence", false);
    expect(before.map(p => p.role)).toEqual(["source", "camera"]);
    const pip = before[1].dest;
    expect(pip.x + pip.w).toBeLessThanOrEqual(REMIX_W);
    expect(pip.y + pip.h).toBeLessThanOrEqual(REMIX_H);
    expect(remixPlacements("sequence", true)).toEqual([{ role: "camera", dest: { x: 0, y: 0, w: REMIX_W, h: REMIX_H } }]);
  });
});

describe("remix permission and credit", () => {
  it("is on unless the creator turned it off", () => {
    expect(canRemixReel({ user_id: "a", video_url: "v.mp4", allow_remix: true }, "b")).toBe(true);
    expect(canRemixReel({ user_id: "a", video_url: "v.mp4" }, "b")).toBe(true);
    expect(canRemixReel({ user_id: "a", video_url: "v.mp4", allow_remix: false }, "b")).toBe(false);
  });
  it("lets you remix your own reel and needs a video and a signed-in viewer", () => {
    expect(canRemixReel({ user_id: "a", video_url: "v.mp4", allow_remix: false }, "a")).toBe(true);
    expect(canRemixReel({ user_id: "a", video_url: null }, "b")).toBe(false);
    expect(canRemixReel({ user_id: "a", video_url: "v.mp4" }, undefined)).toBe(false);
  });
  it("credits the original creator, even if their profile can't be found", () => {
    expect(remixCreditLabel({ remix_credit_user: "u1" }, "maya")).toBe("Remixed from @maya");
    expect(remixCreditLabel({ remix_credit_user: "u1" }, null)).toBe("Remixed from @creator");
    expect(remixCreditLabel({ remix_credit_user: null }, "maya")).toBeNull();
  });
});
