import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
import { attachDub, fetchDub, findVoice, rateFor, speechTag } from "@/features/i18n/dub";

const caps = [{ start: 0, end: 2, text: "Habari zenu" }, { start: 2, end: 3, text: "Karibuni sana kwenye video hii ya leo" }];
const fakeVideo = () => {
  const v = document.createElement("video");
  let t = 0, paused = false;
  Object.defineProperty(v, "currentTime", { get: () => t, set: (x) => { t = x; }, configurable: true });
  Object.defineProperty(v, "paused", { get: () => paused, configurable: true });
  v.volume = 0.9;
  return { v, at: (s: number) => { t = s; v.dispatchEvent(new Event("timeupdate")); }, pause: () => { paused = true; v.dispatchEvent(new Event("pause")); }, play: () => { paused = false; v.dispatchEvent(new Event("play")); } };
};

beforeEach(() => { invoke.mockReset(); (window as unknown as { speechSynthesis: unknown }).speechSynthesis = { cancel: vi.fn(), speak: vi.fn(), getVoices: () => [] }; });

describe("attachDub", () => {
  it("speaks each line once as the video reaches it, quieter original, restored after", () => {
    const { v, at } = fakeVideo();
    const say = vi.fn(async (..._args: unknown[]) => {});
    const off = attachDub(v, caps, "sw", { native: true }, say);
    expect(v.volume).toBe(0.15);
    expect(say).toHaveBeenCalledWith("Habari zenu", "sw", 1, { native: true });
    at(1); at(1.5);
    expect(say).toHaveBeenCalledTimes(1);           // same line: not repeated
    at(2.1);
    expect(say).toHaveBeenCalledTimes(2);
    expect(say.mock.calls[1][2]).toBeGreaterThan(1); // long line in a short slot: spoken a bit faster
    off();
    expect(v.volume).toBe(0.9);
  });

  it("stays quiet while paused and starts again after a seek", () => {
    const { v, at, pause, play } = fakeVideo();
    const say = vi.fn(async (..._args: unknown[]) => {});
    attachDub(v, caps, "sw", { native: true }, say);
    pause(); at(2.5);
    expect(say).toHaveBeenCalledTimes(1);
    play(); v.dispatchEvent(new Event("seeking")); at(0.5);
    expect(say).toHaveBeenCalledTimes(2);
    expect(say.mock.calls[1][0]).toBe("Habari zenu");
  });

  it("with no voice for the language, never speaks and leaves the sound alone (subtitles only)", () => {
    const { v, at } = fakeVideo();
    const say = vi.fn(async (..._args: unknown[]) => {});
    attachDub(v, caps, "xh", null, say); at(2.5);
    expect(say).not.toHaveBeenCalled();
    expect(v.volume).toBe(0.9);
  });
});

describe("voices and pacing", () => {
  it("never speaks slower than normal or faster than 1.6x", () => {
    expect(rateFor("hi", 5)).toBe(1);
    expect(rateFor("x".repeat(300), 1)).toBe(1.6);
    expect(rateFor("x".repeat(30), 1.5)).toBeCloseTo(1.333, 2);
  });
  it("maps codes the voice engines use", () => {
    expect(speechTag("zh-Hant")).toBe("zh-TW");
    expect(speechTag("sw")).toBe("sw");
  });
  it("finds a browser voice for the language, or none", async () => {
    (window.speechSynthesis as unknown as { getVoices: () => unknown[] }).getVoices = () => [{ lang: "sw-KE", localService: true, name: "Swahili" }, { lang: "en-US", localService: true, name: "En" }];
    expect((await findVoice("sw"))?.web?.name).toBe("Swahili");
    expect(await findVoice("yo")).toBeNull();
  });
});

describe("fetchDub", () => {
  it("returns the translated lines and reuses them", async () => {
    invoke.mockResolvedValue({ data: { captions: caps }, error: null });
    expect(await fetchDub("reel", "r1", "sw")).toEqual(caps);
    await fetchDub("reel", "r1", "sw");
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("translate", { body: { kind: "reel", id: "r1", lang: "sw" } });
  });
  it("passes on the server's reason, and can be retried", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(JSON.stringify({ error: "This video is too long to translate." })) } });
    await expect(fetchDub("post", "p1", "fr")).rejects.toThrow("This video is too long to translate.");
    invoke.mockResolvedValueOnce({ data: { captions: [] }, error: null });
    expect(await fetchDub("post", "p1", "fr")).toEqual([]);
  });
});
