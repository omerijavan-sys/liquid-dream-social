import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { isBaked, markBaked, songUrl, bakeMusic } from "@/utils/bakeMusic";

vi.mock("@/services/MusicEngine", () => ({
  getMusicState: () => ({ track: null, paused: true }), livePos: () => 0, setMusicVolume: vi.fn(),
  playSong: vi.fn(), playUrl: vi.fn(), seekMusic: vi.fn(), stopMusic: vi.fn(), toggleMusic: vi.fn(),
  useMusic: () => ({ track: null, paused: true, pos: 0 }),
}));
import PostMusicPlayer from "@/components/PostMusicPlayer";

describe("songs locked into posts", () => {
  it("marks and unmarks a baked song url", () => {
    const u = "https://example.test/song.mp3";
    expect(isBaked(u)).toBe(false);
    expect(isBaked(markBaked(u))).toBe(true);
    expect(songUrl(markBaked(u))).toBe(u);
    expect(songUrl(u)).toBe(u);
    expect(songUrl(markBaked(null))).toBeNull();
  });

  it("shows only the song name for baked posts, with no separate play button", () => {
    render(<PostMusicPlayer music={{ title: "Song", artist: "Artist", stream_url: markBaked("https://x.test/a.mp3") }} />);
    expect(screen.getByText("Song · Artist")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("gives up quietly (null) when the browser can't record", async () => {
    const f = new File(["x"], "a.jpg", { type: "image/jpeg" });
    expect(await bakeMusic(f, "image", { url: "https://x.test/a.mp3" })).toBeNull();
  });
});
