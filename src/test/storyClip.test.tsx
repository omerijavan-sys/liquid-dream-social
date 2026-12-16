import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/premium", () => ({ usePremium: () => ({ level: 0 }) }));
vi.mock("@/services/GlobalMusicService", () => ({
  searchGlobalMusic: vi.fn(async () => [{ id: "s1", title: "Song", artist: "Artist", artwork: null, streamUrl: "https://x.test/a.mp3", duration: 200 }]),
}));
vi.mock("@/services/MusicEngine", () => ({
  getMusicState: () => ({ track: null, paused: true }), playSong: vi.fn(), playUrl: vi.fn(async () => undefined),
  seekMusic: vi.fn(), stopMusic: vi.fn(), toggleMusic: vi.fn(), useMusic: () => ({ track: null, paused: true, pos: 0, dur: 0, loading: false }),
}));
import StoryComposer from "@/features/stories/StoryComposer";

describe("story editor song part", () => {
  it("lets you pick which part of the song plays and shares it", async () => {
    globalThis.URL.createObjectURL = vi.fn(() => "blob:x");
    globalThis.URL.revokeObjectURL = vi.fn();
    const onShare = vi.fn();
    render(<MemoryRouter><StoryComposer file={new File(["x"], "p.jpg", { type: "image/jpeg" })} onShare={onShare} onClose={() => undefined} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Music" }));
    fireEvent.click(await screen.findByText("Song"));
    expect(screen.getByText("Choose the part that plays")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Song part"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Share story" }));
    await waitFor(() => expect(onShare).toHaveBeenCalled());
    const d = onShare.mock.calls[0][0];
    expect(d.track.title).toBe("Song");
    expect(d.clip.start).toBe(40);
    expect(d.clip.len).toBe(15);
  });
});
