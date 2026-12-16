import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }), upsert: () => ({ then: (f: () => void) => f() }) }) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
const navigate = vi.fn();
vi.mock("react-router-dom", async (orig) => ({ ...(await orig<typeof import("react-router-dom")>()), useNavigate: () => navigate }));

import { cleanMemories, dayKey, groupByYears, hideMemoriesToday, isHiddenToday, memoryArgs, yearsAgoLabel, MEMORIES_HIDDEN_KEY } from "@/features/memories/memories";
import MemoriesCard from "@/features/memories/MemoriesCard";

const mem = (over: Record<string, unknown> = {}) => ({ id: "p1", kind: "post", media_url: "https://x/a.jpg", thumbnail_url: null, caption: "Beach day", created_at: "2023-12-16T10:00:00Z", years_ago: 3, ...over });

beforeEach(() => { rpc.mockReset(); navigate.mockReset(); localStorage.clear(); });

describe("memory dates", () => {
  it("asks for today's month and day, in the app's own calendar", () => {
    expect(memoryArgs(new Date(2026, 11, 16))).toEqual({ _month: 12, _day: 16, _year: 2026 });
  });
  it("adds 29 February on 28 February in a year without one, not in a leap year", () => {
    expect(memoryArgs(new Date(2026, 1, 28))).toMatchObject({ _also_month: 2, _also_day: 29 });
    expect(memoryArgs(new Date(2028, 1, 28))).not.toHaveProperty("_also_month");
    expect(memoryArgs(new Date(2100, 1, 28))).toHaveProperty("_also_month"); // 2100 is not a leap year
  });
  it("labels years", () => {
    expect(yearsAgoLabel(1)).toBe("1 year ago");
    expect(yearsAgoLabel(4)).toBe("4 years ago");
  });
  it("remembers hiding for today only", () => {
    const today = new Date(2026, 11, 16), tomorrow = new Date(2026, 11, 17);
    expect(isHiddenToday(today)).toBe(false);
    hideMemoriesToday(today);
    expect(localStorage.getItem(MEMORIES_HIDDEN_KEY)).toBe(dayKey(today));
    expect(isHiddenToday(today)).toBe(true);
    expect(isHiddenToday(tomorrow)).toBe(false);
  });
  it("drops malformed rows and groups the rest, nearest year first", () => {
    const rows = cleanMemories([mem({ id: "a", years_ago: 3 }), mem({ id: "b", years_ago: 1 }), mem({ id: "c", years_ago: 3 }), { id: "bad" }, mem({ id: "d", media_url: "" }), mem({ id: "e", kind: "dm" }), mem({ id: "f", years_ago: 0 })]);
    expect(rows.map(r => r.id)).toEqual(["a", "b", "c"]);
    expect(groupByYears(rows).map(g => [g.years, g.items.map(i => i.id)])).toEqual([[1, ["b"]], [3, ["a", "c"]]]);
    expect(cleanMemories(null)).toEqual([]);
  });
});

describe("MemoriesCard", () => {
  const renderCard = () => render(<MemoryRouter><MemoriesCard /></MemoryRouter>);

  it("shows nothing when there are no memories today", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    renderCard();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("memories_on_this_day", expect.objectContaining({ _month: expect.any(Number) })));
    expect(screen.queryByLabelText("On this day")).toBeNull();
  });

  it("shows today's memories, opens one, and says only you can see them", async () => {
    rpc.mockResolvedValue({ data: [mem(), mem({ id: "r1", kind: "reel", media_url: "https://x/r.mp4", years_ago: 5, caption: "Reel fun" })], error: null });
    renderCard();
    expect(await screen.findByText(/only you can see this/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /see memories/i }));
    expect(await screen.findByText("3 years ago")).toBeTruthy();
    fireEvent.click(screen.getByText("Beach day"));
    expect(navigate).toHaveBeenCalledWith("/?post=p1");
  });

  it("can be hidden for the day, and stays off when memories are switched off in settings", async () => {
    rpc.mockResolvedValue({ data: [mem()], error: null });
    const { unmount } = renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /hide memories for today/i }));
    await waitFor(() => expect(screen.queryByLabelText("On this day")).toBeNull());
    unmount();
    localStorage.clear();
    localStorage.setItem("primegram-content-prefs", JSON.stringify({ memoriesOn: false }));
    rpc.mockClear();
    renderCard();
    await new Promise(r => setTimeout(r, 20));
    expect(rpc).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("On this day")).toBeNull();
  });
});
