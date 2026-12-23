import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ProfileCover from "@/components/ProfileCover";
import { MAX_COVER_SECONDS, clampCoverRange, coverOutputSize, cropIsWholeFrame, evenCrop, initialCoverRange, trimCoverClip } from "@/features/profile/videoCover";
import { centeredView, cropRect } from "@/features/profile/cropMath";

describe("video cover trim range", () => {
  it("starts on the first 10 seconds, or the whole clip when it's shorter", () => {
    expect(initialCoverRange(60)).toEqual({ start: 0, end: MAX_COVER_SECONDS });
    expect(initialCoverRange(4.2)).toEqual({ start: 0, end: 4.2 });
  });

  it("never keeps more than 10 seconds", () => {
    const r = clampCoverRange({ start: 5, end: 30 }, 60, "end");
    expect(r.end - r.start).toBeLessThanOrEqual(MAX_COVER_SECONDS);
    expect(r.end).toBe(30);
    const s = clampCoverRange({ start: 2, end: 30 }, 60, "start");
    expect(s.end - s.start).toBeLessThanOrEqual(MAX_COVER_SECONDS);
    expect(s.start).toBe(2);
  });

  it("keeps at least one second and stays inside the video", () => {
    const r = clampCoverRange({ start: 9.8, end: 10 }, 20, "start");
    expect(r.end - r.start).toBeGreaterThanOrEqual(1);
    const moved = clampCoverRange({ start: 55, end: 65 }, 60, "both");
    expect(moved).toEqual({ start: 50, end: 60 });
    const back = clampCoverRange({ start: -3, end: 7 }, 60, "both");
    expect(back).toEqual({ start: 0, end: 10 });
  });

  it("sizes the clip down to a light banner", () => {
    expect(coverOutputSize(3840, 2160)).toEqual({ width: 960, height: 540 });
    expect(coverOutputSize(1080, 1920)).toEqual({ width: 540, height: 960 });
    expect(coverOutputSize(640, 360)).toEqual({ width: 640, height: 360 });
  });

  it("refuses a clip longer than 10 seconds", async () => {
    const f = new File([new Uint8Array(10)], "v.mp4", { type: "video/mp4" });
    await expect(trimCoverClip(f, { start: 0, end: 12 })).rejects.toThrow(/10 seconds/);
  });
});

describe("video cover framing", () => {
  const frame = { w: 320, h: 180 };
  it("crops a portrait phone video to a 16:9 band in the middle", () => {
    const vid = { w: 1080, h: 1920 };
    const c = evenCrop(cropRect(vid, frame, centeredView(vid, frame)), vid);
    expect(c.width).toBe(1080);
    expect(c.height).toBe(606);
    expect(c.top).toBe(656);
    expect(c.left).toBe(0);
    expect(cropIsWholeFrame(c, vid)).toBe(false);
  });

  it("keeps a 16:9 video whole when it isn't zoomed", () => {
    const vid = { w: 1920, h: 1080 };
    const c = evenCrop(cropRect(vid, frame, centeredView(vid, frame)), vid);
    expect(c).toEqual({ left: 0, top: 0, width: 1920, height: 1080 });
    expect(cropIsWholeFrame(c, vid)).toBe(true);
  });

  it("never reaches outside the video", () => {
    const vid = { w: 1281, h: 721 };
    const c = evenCrop({ sx: -5, sy: 700, sw: 1300, sh: 800 }, vid);
    expect(c.left).toBeGreaterThanOrEqual(0);
    expect(c.top).toBeGreaterThanOrEqual(0);
    expect(c.left + c.width).toBeLessThanOrEqual(vid.w);
    expect(c.top + c.height).toBeLessThanOrEqual(vid.h);
    expect(c.width % 2 + c.height % 2).toBe(0);
  });
});

describe("profile cover", () => {
  it("plays the video cover muted and looping for visitors", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    render(<ProfileCover url="https://x.test/c.jpg" videoUrl="https://x.test/c.mp4" posterUrl="https://x.test/p.jpg" />);
    const v = screen.getByTestId("cover-video") as HTMLVideoElement;
    expect(v.muted).toBe(true);
    expect(v.loop).toBe(true);
    expect(v.getAttribute("poster")).toBe("https://x.test/p.jpg");
    vi.unstubAllGlobals();
  });

  it("shows the photo when there's no video", () => {
    const { container } = render(<ProfileCover url="https://x.test/c.jpg" />);
    expect(screen.queryByTestId("cover-video")).toBeNull();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://x.test/c.jpg");
  });

  it("shows the still to viewers who asked for less motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const { container } = render(<ProfileCover videoUrl="https://x.test/c.mp4" posterUrl="https://x.test/p.jpg" />);
    expect(screen.queryByTestId("cover-video")).toBeNull();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://x.test/p.jpg");
    vi.unstubAllGlobals();
  });
});
