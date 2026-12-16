import { describe, expect, it, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";

vi.mock("@/utils/authFetch", () => ({ authHeader: async () => "Bearer t" }));

import { activeCaption, encodeWav, normalizeCaptions, toMono16k, MAX_CAPTIONS } from "@/features/reels/captions";
import { ReelSubtitles } from "@/features/reels/ReelBits";

describe("caption lines", () => {
  it("drops junk, trims, orders and stops lines overlapping", () => {
    const out = normalizeCaptions([
      { start: 4, end: 6, text: "  second   line " },
      { start: 0, end: 5, text: "first" },
      { start: 1, end: 2, text: "   " },
      { start: "x", end: 2, text: "bad" },
      null,
      { start: 8, end: 8, text: "tiny" },
    ]);
    expect(out.map(c => c.text)).toEqual(["first", "second line", "tiny"]);
    expect(out[0].end).toBe(4); // ends when the next line starts
    expect(out[2].end).toBeGreaterThan(out[2].start); // never zero length
  });
  it("accepts only arrays and caps the number and length of lines", () => {
    expect(normalizeCaptions("nope")).toEqual([]);
    expect(normalizeCaptions(null)).toEqual([]);
    const many = Array.from({ length: MAX_CAPTIONS + 20 }, (_, i) => ({ start: i, end: i + 0.9, text: "a" }));
    expect(normalizeCaptions(many)).toHaveLength(MAX_CAPTIONS);
    expect(normalizeCaptions([{ start: 0, end: 1, text: "x".repeat(500) }])[0].text).toHaveLength(140);
  });
  it("finds the line to show at a moment in the video", () => {
    const c = normalizeCaptions([{ start: 1, end: 2, text: "a" }, { start: 3, end: 4, text: "b" }]);
    expect(activeCaption(c, 0.5)).toBeNull();
    expect(activeCaption(c, 1)?.text).toBe("a");
    expect(activeCaption(c, 2.5)).toBeNull();
    expect(activeCaption(c, 3.9)?.text).toBe("b");
    expect(activeCaption(c, 4)).toBeNull();
    expect(activeCaption(null, 1)).toBeNull();
  });
});

describe("audio for the speech service", () => {
  it("mixes to mono and resamples to 16 kHz", () => {
    const left = new Float32Array(48000).fill(1);
    const right = new Float32Array(48000).fill(0);
    const out = toMono16k([left, right], 48000);
    expect(out).toHaveLength(16000);
    expect(out[100]).toBeCloseTo(0.5);
    expect(toMono16k([], 48000)).toHaveLength(0);
  });
  it("writes a valid 16-bit mono WAV", async () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]));
    expect(wav.type).toBe("audio/wav");
    expect(wav.size).toBe(44 + 8);
    const bytes = new Uint8Array(await new Promise<ArrayBuffer>((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result as ArrayBuffer); fr.readAsArrayBuffer(wav); }));
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe("WAVE");
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getInt16(46, true)).toBe(32767);
    expect(view.getInt16(48, true)).toBe(-32768);
  });
});

describe("subtitles overlay", () => {
  it("shows the line for the current time and updates as the video plays", () => {
    const video = document.createElement("video");
    let t = 0.2;
    Object.defineProperty(video, "currentTime", { get: () => t });
    const captions = normalizeCaptions([{ start: 1, end: 2, text: "hello there" }]);
    render(<ReelSubtitles video={video} captions={captions} />);
    expect(screen.queryByTestId("reel-subtitle")).toBeNull();
    t = 1.4;
    act(() => { video.dispatchEvent(new Event("timeupdate")); });
    expect(screen.getByTestId("reel-subtitle").textContent).toBe("hello there");
    t = 2.5;
    act(() => { video.dispatchEvent(new Event("timeupdate")); });
    expect(screen.queryByTestId("reel-subtitle")).toBeNull();
  });
});
