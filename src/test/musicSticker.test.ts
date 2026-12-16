import { describe, expect, it } from "vitest";
import { cleanMusicSticker, currentLine, linesForClip, parseLrc } from "@/features/stories/MusicSticker";
import { isDirectSource, isYtSource } from "@/services/SongSource";

const LRC = "[00:10.00] First line\n[00:20.50] Second line\n[00:31.00] Third line\n[00:45.00] Fourth line\n[01:02.00] Last";

describe("story song lyrics", () => {
  it("reads timed lyrics", () => {
    const lines = parseLrc(LRC);
    expect(lines).toHaveLength(5);
    expect(lines[1]).toEqual({ t: 20.5, l: "Second line" });
    expect(lines[4].t).toBe(62);
  });
  it("keeps only the chosen part, timed from its start", () => {
    const clip = linesForClip(parseLrc(LRC), 25, 15);
    expect(clip).toEqual([{ t: 0, l: "Second line" }, { t: 6, l: "Third line" }]);
    expect(currentLine(clip, 3)).toEqual({ now: "Second line", next: "Third line" });
    expect(currentLine(clip, 7).now).toBe("Third line");
  });
  it("cleans the sticker before saving", () => {
    expect(cleanMusicSticker({ x: 2, y: -1, style: "card" })).toEqual({ x: 0.92, y: 0.08, style: "card" });
    expect(cleanMusicSticker({ x: 0.5, y: 0.5, style: "bogus" as never })).toBeNull();
    const many = Array.from({ length: 60 }, (_, i) => ({ t: i, l: "x".repeat(300) }));
    const c = cleanMusicSticker({ x: 0.5, y: 0.5, style: "lyrics", lyrics: many })!;
    expect(c.lyrics).toHaveLength(40);
    expect(c.lyrics![0].l).toHaveLength(100);
    expect(cleanMusicSticker({ x: 0.5, y: 0.5, style: "card", lyrics: many })!.lyrics).toBeUndefined();
  });
  it("tells song sources apart", () => {
    expect(isYtSource("yt:abcdefghijk")).toBe(true);
    expect(isDirectSource("https://a.test/s.mp3")).toBe(true);
    expect(isDirectSource("")).toBe(false);
    expect(isDirectSource("javascript:alert(1)")).toBe(false);
  });
});

import { cleanStoryTexts } from "@/features/stories/StoryText";
describe("story text", () => {
  it("cleans texts before saving", () => {
    expect(cleanStoryTexts([{ text: "  ", x: 0.5, y: 0.5, color: "#fff", bg: false, size: "m" }])).toBeNull();
    const out = cleanStoryTexts(Array.from({ length: 8 }, () => ({ text: "x".repeat(200), x: 5, y: -2, color: "red", bg: true, size: "xl" as never })))!;
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({ text: "x".repeat(120), x: 0.92, y: 0.08, color: "#ffffff", bg: true, size: "m" });
  });
});
