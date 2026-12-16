import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const rpc = vi.fn();
const from = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }));
vi.mock("recharts", () => ({ ResponsiveContainer: ({ children }: { children: unknown }) => <div>{children as never}</div>, BarChart: () => null, Bar: () => null, XAxis: () => null, Tooltip: () => null }));

import { groupByDay, hourLabel, loadScheduled, peakHours, peakLabel, percent, type Insights } from "@/features/creator/insights";
import InsightsPage from "@/features/creator/InsightsPage";

const hours = (o: Record<number, number>) => Array.from({ length: 24 }, (_, h) => o[h] ?? 0);
const base: Insights = { days: 30, reach: 120, views: 340, followers: 500, followers_gained: 12, daily: [], hours: hours({ 9: 5, 20: 30, 21: 20, 22: 8 }), top: [{ kind: "reel", id: "r1", views: 90, caption: "Dance", thumb: null }], audience: null };
const chain = (data: unknown) => { const c: Record<string, unknown> = {}; for (const k of ["select", "eq", "gt", "order", "limit"]) c[k] = () => c; c.then = (r: (v: unknown) => void) => r({ data, error: null }); return c; };

beforeEach(() => { rpc.mockReset(); from.mockReset(); });

describe("insights helpers", () => {
  it("labels hours on a 12 hour clock", () => {
    expect(hourLabel(0)).toBe("12am"); expect(hourLabel(12)).toBe("12pm"); expect(hourLabel(21)).toBe("9pm");
    expect(peakLabel(23)).toBe("11pm–12am");
  });
  it("finds the busiest hours, and says nothing when there are too few views", () => {
    expect(peakHours(base.hours)).toEqual([20, 21, 22]);
    expect(peakHours(hours({ 3: 4 }))).toEqual([]);
    expect(peakHours([1, 2, 3])).toEqual([]);
  });
  it("breaks ties by the earlier hour and ignores empty hours", () => {
    expect(peakHours(hours({ 10: 6, 14: 6, 18: 6, 19: 1 }), 2)).toEqual([10, 14]);
  });
  it("turns counts into whole percentages", () => {
    expect(percent(21, 40)).toBe(53); expect(percent(0, 0)).toBe(0);
  });
  it("groups scheduled posts by local day in date order", () => {
    const a = new Date(2026, 11, 20, 9, 0).toISOString(), b = new Date(2026, 11, 20, 18, 0).toISOString(), c = new Date(2026, 11, 18, 8, 0).toISOString();
    const g = groupByDay([{ id: "1", caption: null, thumb: null, media_type: "image", at: a }, { id: "2", caption: null, thumb: null, media_type: "image", at: b }, { id: "3", caption: null, thumb: null, media_type: "image", at: c }]);
    expect(g.map(x => [x.day, x.items.length])).toEqual([["2026-12-18", 1], ["2026-12-20", 2]]);
  });
  it("asks only for the creator's future posts", async () => {
    from.mockImplementation(() => chain([{ id: "p1", caption: "Soon", thumbnail_url: null, media_url: "u", media_type: "image", created_at: "2030-01-01T00:00:00Z" }]));
    const rows = await loadScheduled("me", new Date("2026-12-18T00:00:00Z"));
    expect(rows).toEqual([{ id: "p1", caption: "Soon", thumb: "u", media_type: "image", at: "2030-01-01T00:00:00Z" }]);
    expect(from).toHaveBeenCalledWith("posts");
  });
});

describe("InsightsPage", () => {
  it("shows reach, followers, best times and top posts", async () => {
    rpc.mockResolvedValue({ data: base, error: null });
    from.mockImplementation(() => chain([]));
    render(<MemoryRouter><InsightsPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId("reach").textContent).toBe("120"));
    expect(screen.getByTestId("views").textContent).toBe("340");
    expect(screen.getByTestId("followers").textContent).toMatch(/500 followers · \+12/);
    expect(screen.getByTestId("peaks").textContent).toContain("8pm–9pm");
    expect(screen.getByText(/Reel · Dance/)).toBeTruthy();
    expect(screen.getByTestId("no-audience").textContent).toMatch(/at least 20 adult viewers/);
    expect(rpc).toHaveBeenCalledWith("creator_insights", expect.objectContaining({ _days: 30 }));
  });
  it("shows the age mix as percentages when there is one", async () => {
    rpc.mockResolvedValue({ data: { ...base, audience: { known: 40, bands: [{ band: "18-24", n: 30 }, { band: "45+", n: 10 }] } }, error: null });
    from.mockImplementation(() => chain([]));
    render(<MemoryRouter><InsightsPage /></MemoryRouter>);
    const list = await screen.findByTestId("audience");
    expect(list.textContent).toContain("75%"); expect(list.textContent).toContain("25%");
  });
  it("lists scheduled posts in the calendar", async () => {
    rpc.mockResolvedValue({ data: { ...base, hours: hours({}) }, error: null });
    from.mockImplementation(() => chain([{ id: "p1", caption: "Launch day", thumbnail_url: null, media_url: null, media_type: "video", created_at: new Date(Date.now() + 86_400_000).toISOString() }]));
    render(<MemoryRouter><InsightsPage /></MemoryRouter>);
    expect(await screen.findByText("Launch day")).toBeTruthy();
  });
});
