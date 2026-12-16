import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { DUAL_H, DUAL_W, cameraErrorMessage, dualPlacements, hits, pipRect } from "@/features/reels/dualCamera";
import DualCameraRecorder from "@/features/reels/DualCameraRecorder";

describe("dual camera layout", () => {
  it("shows the back camera full screen with the front camera in a corner window", () => {
    const [main, small] = dualPlacements("pip", false);
    expect(main).toEqual({ cam: "back", dest: { x: 0, y: 0, w: DUAL_W, h: DUAL_H } });
    expect(small.cam).toBe("front");
    expect(small.dest.x + small.dest.w).toBeLessThanOrEqual(DUAL_W);
    expect(small.dest.y + small.dest.h).toBeLessThan(DUAL_H / 2);
  });
  it("swaps which camera is the big one", () => {
    expect(dualPlacements("pip", true).map(p => p.cam)).toEqual(["front", "back"]);
    expect(dualPlacements("split", true).map(p => p.cam)).toEqual(["front", "back"]);
  });
  it("splits the screen into top and bottom halves", () => {
    const [top, bottom] = dualPlacements("split", false);
    expect(top.dest).toEqual({ x: 0, y: 0, w: DUAL_W, h: DUAL_H / 2 });
    expect(bottom.dest).toEqual({ x: 0, y: DUAL_H / 2, w: DUAL_W, h: DUAL_H / 2 });
  });
  it("knows where the small window is for tap-to-swap", () => {
    const r = pipRect("pip")!;
    expect(hits(r, r.x + 1, r.y + 1)).toBe(true);
    expect(hits(r, 5, DUAL_H - 5)).toBe(false);
    expect(pipRect("split")).toBeNull();
    expect(hits(null, 1, 1)).toBe(false);
  });
  it("explains why a camera didn't open", () => {
    expect(cameraErrorMessage({ name: "NotAllowedError" }, false)).toMatch(/allow camera/i);
    expect(cameraErrorMessage({ name: "NotReadableError" }, true)).toMatch(/both cameras at once/i);
    expect(cameraErrorMessage(new Error("x"), false)).toMatch(/couldn't open/i);
  });
});

describe("DualCameraRecorder", () => {
  const track = () => ({ stop: vi.fn(), readyState: "live" });
  const fakeStream = () => ({ getTracks: () => [track()], getVideoTracks: () => [track()], getAudioTracks: () => [] });
  beforeEach(() => { HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined); });
  afterEach(() => vi.restoreAllMocks());

  it("opens the back camera (with sound) and the front camera", async () => {
    const gum = vi.fn().mockImplementation(async () => fakeStream());
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: gum } });
    render(<DualCameraRecorder onClose={vi.fn()} onDone={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: /start recording/i }).hasAttribute("disabled")).toBe(false));
    expect(gum).toHaveBeenCalledTimes(2);
    expect(gum.mock.calls[0][0].audio).toBe(true);
    expect(gum.mock.calls[1][0].audio).toBe(false);
  });

  it("says so plainly when the phone won't open a second camera, and releases the first", async () => {
    const first = fakeStream();
    const stopFirst = vi.spyOn(first.getTracks()[0], "stop");
    const gum = vi.fn().mockResolvedValueOnce({ ...first, getTracks: () => [{ stop: stopFirst }] }).mockRejectedValueOnce(Object.assign(new Error("busy"), { name: "NotReadableError" }));
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: gum } });
    const { unmount } = render(<DualCameraRecorder onClose={vi.fn()} onDone={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/both cameras at once/i);
    expect(screen.getByRole("button", { name: /start recording/i }).hasAttribute("disabled")).toBe(true);
    unmount();
    expect(stopFirst).toHaveBeenCalled();
  });
});
