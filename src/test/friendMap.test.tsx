import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const rpc = vi.fn();
const from = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
const markerAdd = vi.fn();
vi.mock("maplibre-gl", () => {
  class Map { addControl() {} remove() {} flyTo() {} fitBounds() {} }
  class Marker { el: HTMLElement; constructor(o: { element: HTMLElement }) { this.el = o.element; } setLngLat() { return this; } addTo() { markerAdd(); return this; } remove() {} getElement() { return this.el; } }
  class LngLatBounds { extend() { return this; } }
  class NavigationControl {}
  return { Map, Marker, LngLatBounds, NavigationControl };
});
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

import {
  EXPIRY_OPTIONS, freshnessLabel, isPaused, isSharingNow, roundCoord, shouldSend, timeLeftLabel, toggleId, validPosition, MAX_VIEWERS, REFRESH_MS,
} from "@/features/friendmap/friendMap";
import FriendMapPage from "@/features/friendmap/FriendMapPage";

describe("friend map helpers", () => {
  it("rounds to about 1 km", () => {
    expect(roundCoord(-1.29214)).toBe(-1.29);
    expect(roundCoord(36.8279)).toBe(36.83);
  });
  it("only 1, 8 and 24 hours", () => expect(EXPIRY_OPTIONS.map(o => o.hours)).toEqual([1, 8, 24]));
  it("rejects invalid positions", () => {
    expect(validPosition(1, 2)).toBe(true);
    expect(validPosition(NaN, 2)).toBe(false);
    expect(validPosition(91, 2)).toBe(false);
    expect(validPosition(1, -181)).toBe(false);
  });
  it("sharing needs on and not expired; ghost pauses", () => {
    const now = Date.parse("2026-12-17T10:00:00Z");
    const future = "2026-12-17T12:00:00Z", past = "2026-12-17T09:00:00Z";
    expect(isSharingNow({ enabled: true, expires_at: future }, now)).toBe(true);
    expect(isSharingNow({ enabled: true, expires_at: past }, now)).toBe(false);
    expect(isSharingNow({ enabled: false, expires_at: future }, now)).toBe(false);
    expect(isSharingNow(null, now)).toBe(false);
    expect(isPaused({ enabled: true, ghost: true, expires_at: future }, now)).toBe(true);
    expect(isPaused({ enabled: true, ghost: false, expires_at: future }, now)).toBe(false);
  });
  it("labels freshness and time left", () => {
    const now = Date.parse("2026-12-17T10:00:00Z");
    expect(freshnessLabel("2026-12-17T09:59:40Z", now)).toBe("just now");
    expect(freshnessLabel("2026-12-17T09:55:00Z", now)).toBe("5 min ago");
    expect(freshnessLabel("2026-12-17T07:00:00Z", now)).toBe("3 h ago");
    expect(freshnessLabel("2026-12-15T10:00:00Z", now)).toBe("2 d ago");
    expect(timeLeftLabel("2026-12-17T17:59:30Z", now)).toBe("8 h left");
    expect(timeLeftLabel("2026-12-17T10:30:00Z", now)).toBe("30 min left");
    expect(timeLeftLabel("2026-12-17T09:00:00Z", now)).toBe("expired");
  });
  it("sends only when the rounded spot changes or it gets old", () => {
    const last = { lat: -1.29, lng: 36.82, at: 1000 };
    expect(shouldSend(null, 1, 1, 0)).toBe(true);
    expect(shouldSend(last, -1.2921, 36.8219, 2000)).toBe(false);
    expect(shouldSend(last, -1.35, 36.82, 2000)).toBe(true);
    expect(shouldSend(last, -1.2921, 36.8219, 1000 + REFRESH_MS)).toBe(true);
  });
  it("toggles people and caps the list", () => {
    expect(toggleId(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleId(["a", "b"], "a")).toEqual(["b"]);
    const full = Array.from({ length: MAX_VIEWERS }, (_, i) => `u${i}`);
    expect(toggleId(full, "x")).toEqual(full);
  });
});

const profilesQuery = (rows: unknown[]) => { const q: Record<string, unknown> = {}; q.select = () => q; q.in = () => Promise.resolve({ data: rows }); q.eq = () => q; q.limit = () => Promise.resolve({ data: [] }); return q; };

describe("FriendMapPage", () => {
  beforeEach(() => {
    rpc.mockReset(); from.mockReset(); localStorage.clear();
    from.mockImplementation((t: string) => t === "profiles"
      ? profilesQuery([{ user_id: "f1", username: "amina", display_name: "Amina", avatar_url: null }])
      : { select: () => ({ eq: () => ({ limit: () => Promise.resolve({ data: t === "follows" ? [] : [] }) }) }) });
  });

  it("is off by default and starts nothing until you pick people and press Start", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "my_map_state") return Promise.resolve({ data: [{ enabled: false, ghost: false, expires_at: null, viewers: [] }] });
      if (name === "friend_map_feed") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: null });
    });
    render(<MemoryRouter><FriendMapPage /></MemoryRouter>);
    expect(await screen.findByText(/It's off until you start/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Start sharing" }) as HTMLButtonElement).disabled).toBe(true);
    expect(rpc.mock.calls.some(c => c[0] === "start_map_sharing" || c[0] === "update_my_location")).toBe(false);
  });

  it("shows friends who share with you with how fresh they are", async () => {
    const t = new Date(Date.now() - 5 * 60_000).toISOString();
    rpc.mockImplementation((name: string) => {
      if (name === "my_map_state") return Promise.resolve({ data: [{ enabled: false, ghost: false, expires_at: null, viewers: [] }] });
      if (name === "friend_map_feed") return Promise.resolve({ data: [{ user_id: "f1", lat: -1.29, lng: 36.82, updated_at: t, expires_at: new Date(Date.now() + 3600_000).toISOString() }] });
      return Promise.resolve({ data: null });
    });
    render(<MemoryRouter><FriendMapPage /></MemoryRouter>);
    expect(await screen.findByText(/Amina/)).toBeTruthy();
    expect(screen.getAllByText(/5 min ago/).length).toBeGreaterThan(0);
    await waitFor(() => expect(markerAdd).toHaveBeenCalled());
  });

  it("shows the banner and stop button while sharing, and stop deletes", async () => {
    const exp = new Date(Date.now() + 2 * 3600_000).toISOString();
    rpc.mockImplementation((name: string) => {
      if (name === "my_map_state") return Promise.resolve({ data: [{ enabled: true, ghost: false, expires_at: exp, viewers: ["f1"] }] });
      if (name === "friend_map_feed") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: null, error: null });
    });
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { watchPosition: () => 1, clearWatch: () => undefined } });
    render(<MemoryRouter><FriendMapPage /></MemoryRouter>);
    expect(await screen.findByRole("status")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Stop and delete/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("stop_map_sharing"));
  });

  it("teens see a note and nothing is requested", async () => {
    localStorage.setItem("primegram-teen-state", JSON.stringify({ isTeen: true, hasParent: false, controls: null }));
    render(<MemoryRouter><FriendMapPage /></MemoryRouter>);
    expect(await screen.findByText(/isn't available for teen accounts/)).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
});
