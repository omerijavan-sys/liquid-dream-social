import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { cleanLinks, ProfileLinksView } from "@/components/ProfileLinks";

vi.mock("@/services/MusicEngine", () => ({ getMusicState: () => ({ track: null, paused: true }), subscribeMusic: () => () => undefined }));
import { feedMediaHeld, holdFeedMedia, onFeedMediaResume } from "@/lib/mediaHold";

describe("profile links", () => {
  it("keeps only https links, adds https:// when missing, max 5", () => {
    const out = cleanLinks([
      { url: "example.com", title: " Shop " }, { url: "http://a.co/x" }, { url: "javascript:alert(1)" }, { url: "" },
      { url: "https://b.co" }, { url: "https://c.co" }, { url: "https://d.co" }, { url: "https://e.co" },
    ]);
    expect(out[0]).toEqual({ url: "https://example.com", title: "Shop" });
    expect(out[1]).toEqual({ url: "https://a.co/x" });
    expect(out.some((l) => l.url.includes("javascript"))).toBe(false);
    expect(out.length).toBe(5);
  });

  it("shows the first link and reveals the rest", () => {
    render(<MemoryRouter><ProfileLinksView links={[{ url: "https://one.co" }, { url: "https://two.co", title: "Two" }]} /></MemoryRouter>);
    expect(screen.getByText("one.co")).toBeTruthy();
    expect(screen.queryByText("Two")).toBeNull();
    fireEvent.click(screen.getByText("and 1 more"));
    expect(screen.getByText("Two")).toBeTruthy();
  });
});

describe("feed media hold", () => {
  it("pauses page videos while held and asks feed videos to resume after", () => {
    const v = document.createElement("video");
    Object.defineProperty(v, "paused", { value: false, configurable: true });
    const pause = vi.fn(); v.pause = pause;
    document.body.appendChild(v);
    const resumed = vi.fn(); const off = onFeedMediaResume(resumed);
    const release = holdFeedMedia();
    expect(feedMediaHeld()).toBe(true);
    expect(pause).toHaveBeenCalled();
    release(); release();
    expect(feedMediaHeld()).toBe(false);
    expect(resumed).toHaveBeenCalledTimes(1);
    off(); v.remove();
  });
});

describe("linked profiles", () => {
  it("stores a Primegram profile as a valid https link", async () => {
    const { profileLink, cleanLinks: clean } = await import("@/components/ProfileLinks");
    const l = profileLink("11111111-2222-3333-4444-555555555555", "amina");
    expect(l.title).toBe("@amina");
    expect(clean([l])).toEqual([l]);
  });
});
