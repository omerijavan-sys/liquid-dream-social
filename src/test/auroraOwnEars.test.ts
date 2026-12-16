import { describe, it, expect, vi, afterEach } from "vitest";
import { listen, canListen } from "@/lib/auroraSpeech";

afterEach(() => { vi.unstubAllGlobals(); });

describe("Aurora's own ears", () => {
  it("never starts Google's browser speech recognition", async () => {
    const google = vi.fn();
    vi.stubGlobal("webkitSpeechRecognition", google);
    vi.stubGlobal("SpeechRecognition", google);
    const onError = vi.fn();
    await listen({ onFinal: () => {}, onError });
    expect(google).not.toHaveBeenCalled();
    // jsdom has no MediaRecorder, so with Google gone there is nothing to listen with
    expect(canListen()).toBe(false);
    expect(onError).toHaveBeenCalledWith("unsupported");
  });

  it("leaves the wake word to the offline keyword spotter", async () => {
    const onError = vi.fn(), onEnd = vi.fn();
    await listen({ onFinal: () => {}, onError, onEnd, noCloud: true, continuous: true });
    expect(onError).toHaveBeenCalledWith("unsupported");
    expect(onEnd).toHaveBeenCalled();
  });

  it("records the request and sends it to Primegram's speech service", async () => {
    const tracks = [{ stop: vi.fn() }];
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => tracks }) } });
    class FakeRecorder { static isTypeSupported = () => true; state = "inactive"; mimeType = "audio/webm"; ondataavailable?: (e: unknown) => void; onstop?: () => void; start() { this.state = "recording"; } stop() { this.state = "inactive"; void this.onstop?.(); } }
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    class FakeCtx { resume = () => Promise.resolve(); close = () => Promise.resolve(); createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData: () => {} }; } createMediaStreamSource() { return { connect: () => {} }; } }
    vi.stubGlobal("AudioContext", FakeCtx);
    const onReady = vi.fn();
    expect(canListen()).toBe(true);
    const l = await listen({ onFinal: () => {}, onReady });
    expect(onReady).toHaveBeenCalled();
    l.stop();
  });
});
