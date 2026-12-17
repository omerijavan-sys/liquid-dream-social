import { render } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import ProfileReelsViewer from "@/components/ProfileReelsViewer";

vi.mock("@/contexts/MuteContext", () => ({ useMute: () => ({ muted: false, toggleMuted: vi.fn() }) }));

const reels = Array.from({ length: 8 }, (_, i) => ({ id: `r${i}`, video_url: `https://cdn.test/v${i}.mp4`, thumbnail_url: `https://cdn.test/t${i}.jpg` }));

describe("ProfileReelsViewer", () => {
  const played: string[] = [];
  beforeEach(() => {
    played.length = 0;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    HTMLMediaElement.prototype.pause = vi.fn();
    HTMLMediaElement.prototype.play = vi.fn(function (this: HTMLMediaElement) { played.push(this.getAttribute("src") || ""); return Promise.resolve(); });
  });

  it("plays the reel that was tapped, even when it is not the first", () => {
    render(<ProfileReelsViewer open reels={reels} initialReelId="r5" onClose={() => {}} />);
    expect(played).toContain("https://cdn.test/v5.mp4");
  });

  it("only loads the active reel and its neighbours", () => {
    render(<ProfileReelsViewer open reels={reels} initialReelId="r5" onClose={() => {}} />);
    const srcs = [...document.querySelectorAll("video")].map((v) => v.getAttribute("src"));
    expect(srcs).toEqual(["https://cdn.test/v4.mp4", "https://cdn.test/v5.mp4", "https://cdn.test/v6.mp4"]);
  });
});
