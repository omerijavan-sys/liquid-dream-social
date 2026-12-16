import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const maybeSingle = vi.fn();
const upsert = vi.fn(() => ({ then: (f: () => void) => f() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }), upsert, update: () => ({ eq: () => Promise.resolve({ error: null }) }) }) },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));

import { allowedAtLevel, filterBySensitivity, readSensitiveLevel, sensitivityCeiling, syncSensitiveLevelFromAccount, withSensitivityLimit } from "@/features/settings/sensitiveContent";
import { ContentPanel } from "@/components/SettingsExtras";

beforeEach(() => { localStorage.clear(); maybeSingle.mockReset(); upsert.mockClear(); });

describe("sensitive content levels", () => {
  it("maps each level to the highest label it lets through", () => {
    expect(sensitivityCeiling("less")).toBe(0);
    expect(sensitivityCeiling("standard")).toBe(1);
    expect(sensitivityCeiling("more")).toBe(2);
  });
  it("filters items by their label; unlabelled items always pass", () => {
    const items = [{ id: "a", sensitivity: 0 }, { id: "b", sensitivity: 1 }, { id: "c", sensitivity: 2 }, { id: "d" }, { id: "e", sensitivity: null }];
    expect(filterBySensitivity(items, "less").map(i => i.id)).toEqual(["a", "d", "e"]);
    expect(filterBySensitivity(items, "standard").map(i => i.id)).toEqual(["a", "b", "d", "e"]);
    expect(filterBySensitivity(items, "more")).toHaveLength(5);
    expect(allowedAtLevel(2, "standard")).toBe(false);
  });
  it("adds a limit to a query, except at More", () => {
    type Q = { lte: (c: string, v: number) => Q };
    const q: Q & { lte: ReturnType<typeof vi.fn> } = { lte: vi.fn(() => q) };
    withSensitivityLimit(q, "less");
    expect(q.lte).toHaveBeenCalledWith("sensitivity", 0);
    withSensitivityLimit(q, "standard");
    expect(q.lte).toHaveBeenLastCalledWith("sensitivity", 1);
    q.lte.mockClear();
    withSensitivityLimit(q, "more");
    expect(q.lte).not.toHaveBeenCalled();
  });
  it("is Standard until chosen, and ignores a damaged saved value", () => {
    expect(readSensitiveLevel()).toBe("standard");
    localStorage.setItem("primegram-content-prefs", JSON.stringify({ sensitiveContent: "bogus" }));
    expect(readSensitiveLevel()).toBe("standard");
    localStorage.setItem("primegram-content-prefs", "{not json");
    expect(readSensitiveLevel()).toBe("standard");
  });
  it("brings the account's choice to this device once", async () => {
    maybeSingle.mockResolvedValue({ data: { prefs: { sensitiveContent: "less", reelAutoplay: false } } });
    expect(await syncSensitiveLevelFromAccount("u-sync")).toBe("less");
    expect(JSON.parse(localStorage.getItem("primegram-content-prefs")!)).toMatchObject({ sensitiveContent: "less" });
    await syncSensitiveLevelFromAccount("u-sync");
    expect(maybeSingle).toHaveBeenCalledTimes(1);
  });
});

describe("Settings: Sensitive content control", () => {
  it("shows Less / Standard / More, defaults to Standard and saves the choice", () => {
    render(<ContentPanel />);
    const group = screen.getByRole("radiogroup", { name: /sensitive content control/i });
    expect(group).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Standard" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Less" }));
    expect(screen.getByRole("radio", { name: "Less" }).getAttribute("aria-checked")).toBe("true");
    expect(readSensitiveLevel()).toBe("less");
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "me", prefs: expect.objectContaining({ sensitiveContent: "less" }) }));
  });
});
