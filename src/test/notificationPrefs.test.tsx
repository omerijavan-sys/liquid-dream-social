import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

const upsert = vi.fn();
let stored: { muted: string[]; calls_in_quiet: boolean } | null = null;
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: stored, error: null }) }) }), upsert: (...a: unknown[]) => upsert(...a) }) },
}));
const authValue = { user: { id: "me" } };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
const timePrefs = { quietOn: false, quietFrom: "22:00", quietTo: "07:00" };
vi.mock("@/features/settings/timeManagement", () => ({ readTimePrefs: () => timePrefs }));

import { KIND_KEYS, quietPayload, quietSignature, toMinutes, withKind } from "@/features/notifications/prefs";
import NotificationPrefsPanel from "@/features/notifications/NotificationPrefsPanel";
import QuietHoursSync from "@/features/notifications/QuietHoursSync";

describe("prefs helpers", () => {
  it("turns HH:MM into minutes and clamps junk", () => {
    expect(toMinutes("22:00")).toBe(1320);
    expect(toMinutes("07:30")).toBe(450);
    expect(toMinutes("")).toBe(0);
    expect(toMinutes("99:99")).toBe(1439);
  });
  it("adds and removes a kind without duplicates or unknown keys", () => {
    expect(withKind([], "likes", false)).toEqual(["likes"]);
    expect(withKind(["likes"], "likes", false)).toEqual(["likes"]);
    expect(withKind(["likes", "bogus"], "likes", true)).toEqual([]);
    expect(KIND_KEYS).not.toContain("security");
  });
  it("builds the server payload and a stable signature", () => {
    expect(quietPayload({ on: true, from: "22:00", to: "07:00" })).toEqual({ quiet_on: true, quiet_from: 1320, quiet_to: 420 });
    expect(quietSignature("u", { on: true, from: "22:00", to: "07:00" })).toBe("u|1|1320|420");
  });
});

describe("NotificationPrefsPanel", () => {
  beforeEach(() => { upsert.mockReset(); upsert.mockResolvedValue({ error: null }); stored = { muted: ["likes"], calls_in_quiet: true }; });
  it("shows saved mutes and saves a change", async () => {
    render(<NotificationPrefsPanel />);
    const likes = await screen.findByRole("switch", { name: "Likes" });
    expect(likes.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("switch", { name: "Comments" }));
    await waitFor(() => expect(upsert).toHaveBeenCalled());
    expect(upsert.mock.calls[0][0]).toMatchObject({ user_id: "me", muted: ["likes", "comments"] });
  });
  it("puts the switch back when saving fails", async () => {
    upsert.mockResolvedValue({ error: { message: "no" } });
    render(<NotificationPrefsPanel />);
    const c = await screen.findByRole("switch", { name: "Comments" });
    fireEvent.click(c);
    await waitFor(() => expect(screen.getByRole("switch", { name: "Comments" }).getAttribute("aria-checked")).toBe("true"));
  });
});

describe("QuietHoursSync", () => {
  beforeEach(() => { upsert.mockReset(); upsert.mockResolvedValue({ error: null }); localStorage.clear(); });
  it("writes nothing for someone who never used quiet hours", async () => {
    timePrefs.quietOn = false;
    render(<QuietHoursSync />);
    await new Promise(r => setTimeout(r, 10));
    expect(upsert).not.toHaveBeenCalled();
  });
  it("copies quiet hours once, then only when they change", async () => {
    timePrefs.quietOn = true;
    render(<QuietHoursSync />);
    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
    expect(upsert.mock.calls[0][0]).toMatchObject({ user_id: "me", quiet_on: true, quiet_from: 1320, quiet_to: 420 });
    window.dispatchEvent(new Event("focus"));
    await new Promise(r => setTimeout(r, 10));
    expect(upsert).toHaveBeenCalledTimes(1);
    timePrefs.quietOn = false; // switching it off must reach the server too
    window.dispatchEvent(new Event("prime:time-prefs"));
    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(2));
    expect(upsert.mock.calls[1][0]).toMatchObject({ quiet_on: false });
  });
});
