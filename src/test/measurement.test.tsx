import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

const rpc = vi.fn();
const insert = vi.fn(() => Promise.resolve({ error: null }));
let flagRows: unknown[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: (t: string) => ({ insert, select: () => ({ order: () => Promise.resolve({ data: t === "feature_flags" ? flagRows : [], error: null }) }) }),
  },
}));
const authValue = { user: { id: "me" } };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
let teen = false;
vi.mock("@/features/teen/teen", () => ({ readTeenState: () => (teen ? { isTeen: true } : null) }));

import { isOn, pct, rate, enoughToCompare, resetFlags, useFlag } from "@/features/measure/flags";
import { groupUsage } from "@/features/measure/events";
import FeaturesAdmin from "@/features/measure/FeaturesAdmin";
import { trackEvent } from "@/utils/telemetry";

describe("flag helpers", () => {
  it("treats unknown or unloaded flags as on, so a failed load never hides a feature", () => {
    expect(isOn(null, "x")).toBe(true);
    expect(isOn({}, "x")).toBe(true);
    expect(isOn({ x: false }, "x")).toBe(false);
    expect(isOn({ x: true }, "x")).toBe(true);
    expect(isOn(null, "x", false)).toBe(false);
  });
  it("computes rates and refuses thin comparisons", () => {
    expect(rate(1, 0)).toBeNull();
    expect(pct(null)).toBe("n/a");
    expect(pct(0.256)).toBe("26%");
    expect(pct(0.034)).toBe("3.4%");
    expect(enoughToCompare({ on_active: 40, on_did: 4, off_active: 29, off_did: 1 })).toBe(false);
    expect(enoughToCompare({ on_active: 40, on_did: 4, off_active: 30, off_did: 1 })).toBe(true);
  });
});

describe("report grouping", () => {
  it("lists known events (even at zero) and puts the rest under Other", () => {
    const g = groupUsage([{ name: "earnings_view", events: 5, users: 3, last_at: "x" }, { name: "weird_event", events: 2, users: 1, last_at: "y" }]);
    const creators = g.find(x => x.group === "Creators")!;
    expect(creators.rows.find(r => r.name === "earnings_view")).toMatchObject({ events: 5, users: 3, label: "Opened Earnings" });
    expect(creators.rows.find(r => r.name === "insights_view")).toMatchObject({ events: 0, users: 0 });
    expect(g.find(x => x.group === "Other")!.rows[0]).toMatchObject({ name: "weird_event", label: "weird_event" });
    expect(groupUsage([]).find(x => x.group === "Other")).toBeUndefined();
  });
});

describe("useFlag", () => {
  const Probe = () => <p>{useFlag("insights") ? "on" : "off"}</p>;
  beforeEach(() => { rpc.mockReset(); resetFlags(); });
  it("shows the feature until the server says otherwise", async () => {
    rpc.mockResolvedValue({ data: { insights: false }, error: null });
    render(<Probe />);
    expect(screen.getByText("on")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("off")).toBeTruthy());
  });
  it("keeps the feature on when flags can't be loaded", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "down" } });
    render(<Probe />);
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.getByText("on")).toBeTruthy();
  });
});

describe("telemetry", () => {
  beforeEach(() => { insert.mockClear(); teen = false; });
  it("logs an event for adults", () => {
    trackEvent("measure_test_adult");
    expect(insert).toHaveBeenCalledTimes(1);
  });
  it("never logs teen accounts", () => {
    teen = true;
    trackEvent("measure_test_teen");
    expect(insert).not.toHaveBeenCalled();
  });
});

describe("FeaturesAdmin", () => {
  beforeEach(() => {
    rpc.mockReset(); resetFlags();
    flagRows = [{ key: "find_friends", description: "Find friends", enabled: true, rollout: 100, updated_at: "" }];
    rpc.mockImplementation((fn: string) => {
      if (fn === "feature_usage") return Promise.resolve({ data: [{ name: "earnings_view", events: "7", users: "4", last_at: "z" }], error: null });
      if (fn === "flag_effect") return Promise.resolve({ data: { on_active: 100, on_did: 20, off_active: 10, off_did: 1 }, error: null });
      return Promise.resolve({ data: null, error: null });
    });
  });
  it("shows usage, saves a flag and compares on vs off", async () => {
    render(<FeaturesAdmin glass="" />);
    expect(await screen.findByText("7 times · 4 people")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "find_friends on" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_flag", { _key: "find_friends", _enabled: false, _rollout: 100, _description: "" }));
    fireEvent.change(screen.getByLabelText("Flag"), { target: { value: "find_friends" } });
    fireEvent.change(screen.getByLabelText("Event"), { target: { value: "earnings_view" } });
    fireEvent.click(screen.getByText("Compare"));
    const out = await screen.findByTestId("effect");
    expect(out.textContent).toContain("20%");
    expect(out.textContent).toContain("Too few people");
  });
  it("rejects a new flag with a bad name through the server and keeps going", async () => {
    rpc.mockImplementation((fn: string) => (fn === "set_flag" ? Promise.resolve({ data: null, error: { message: "Use 2 to 40 lowercase letters, numbers or underscores" } }) : Promise.resolve({ data: [], error: null })));
    render(<FeaturesAdmin glass="" />);
    fireEvent.change(await screen.findByLabelText("New flag name"), { target: { value: "Bad Name" } });
    fireEvent.click(screen.getByText("Add"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_flag", expect.objectContaining({ _key: "bad name" })));
  });
});
