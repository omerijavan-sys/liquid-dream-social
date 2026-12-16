import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DEFAULT_ORIGINAL_PERCENT, pickAudioMime, toGain, voiceMix } from "@/features/reels/voiceover";
import VoiceoverRecorder from "@/features/reels/VoiceoverRecorder";

describe("voiceover helpers", () => {
  it("turns a slider value into a safe gain", () => {
    expect(toGain(0)).toBe(0);
    expect(toGain(35)).toBeCloseTo(0.35);
    expect(toGain(250)).toBe(1);
    expect(toGain(-5)).toBe(0);
    expect(toGain(Number.NaN)).toBe(1);
  });
  it("mixes your voice at full level over the chosen original sound, played once", () => {
    expect(voiceMix({ blob: new Blob(["x"]), videoVol: 0.2 }, "blob:abc")).toMatchObject({ url: "blob:abc", musicVol: 1, videoVol: 0.2, once: true, start: 0 });
    expect(DEFAULT_ORIGINAL_PERCENT).toBeLessThan(100);
  });
  it("picks the first recording format the device supports", () => {
    vi.stubGlobal("MediaRecorder", { isTypeSupported: (m: string) => m === "audio/webm" });
    expect(pickAudioMime()).toBe("audio/webm");
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => false });
    expect(pickAudioMime()).toBeUndefined();
    vi.unstubAllGlobals();
  });
});

describe("VoiceoverRecorder", () => {
  class FakeRecorder {
    static last: FakeRecorder | null = null;
    state = "inactive"; mimeType = "audio/webm";
    ondataavailable: ((e: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null;
    constructor() { FakeRecorder.last = this; }
    static isTypeSupported() { return true; }
    start() { this.state = "recording"; }
    stop() { this.state = "inactive"; this.ondataavailable?.({ data: new Blob(["voice-bytes"]) }); this.onstop?.(); }
  }
  beforeEach(() => {
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) } });
    URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
    window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    window.HTMLMediaElement.prototype.pause = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("records, lets you set the original sound level, and hands back the narration", async () => {
    const onDone = vi.fn();
    render(<VoiceoverRecorder file={new File(["v"], "v.mp4", { type: "video/mp4" })} onClose={vi.fn()} onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: /start recording voiceover/i }));
    await waitFor(() => screen.getByRole("button", { name: /stop recording/i }));
    fireEvent.click(screen.getByRole("button", { name: /stop recording/i }));
    const slider = await screen.findByLabelText(/original sound level/i);
    fireEvent.change(slider, { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: /use/i }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone.mock.calls[0][0].videoVol).toBeCloseTo(0.2);
    expect(onDone.mock.calls[0][0].blob.size).toBeGreaterThan(0);
  });

  it("lets you redo a take", async () => {
    render(<VoiceoverRecorder file={new File(["v"], "v.mp4", { type: "video/mp4" })} onClose={vi.fn()} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /start recording voiceover/i }));
    await waitFor(() => screen.getByRole("button", { name: /stop recording/i }));
    fireEvent.click(screen.getByRole("button", { name: /stop recording/i }));
    fireEvent.click(await screen.findByRole("button", { name: /redo/i }));
    expect(screen.getByRole("button", { name: /start recording voiceover/i })).toBeTruthy();
  });
});
