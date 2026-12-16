import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const rpc = vi.fn();
const tables: Record<string, unknown> = {};
const chain = (table: string) => {
  const result = () => Promise.resolve({ data: tables[table] ?? [], error: null });
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
  q.maybeSingle = () => Promise.resolve({ data: Array.isArray(tables[table]) ? (tables[table] as unknown[])[0] ?? null : tables[table] ?? null, error: null });
  q.then = (f: (v: unknown) => unknown, r?: (e: unknown) => unknown) => result().then(f, r);
  return q;
};
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (t: string) => chain(t) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));

import { ageOn, applyTeenTimeLimits, birthDateError, clampTeenLevel, TEEN_CACHE_KEY, type TeenState } from "@/features/teen/teen";
import SupervisionPanel from "@/features/teen/SupervisionPanel";

const teenState = (over: Partial<TeenState["controls"] & object> = {}): TeenState => ({
  isTeen: true, hasParent: true,
  controls: { daily_limit_minutes: 60, quiet_on: true, quiet_from: "21:00", quiet_to: "06:30", dm_policy: "following", content_level: "less", ...over },
});

beforeEach(() => { rpc.mockReset(); for (const k of Object.keys(tables)) delete tables[k]; localStorage.clear(); });

describe("age rules", () => {
  it("counts whole years and handles birthdays", () => {
    const now = new Date(2026, 11, 16); // 16 Dec 2026
    expect(ageOn("2013-12-16", now)).toBe(13);
    expect(ageOn("2013-12-17", now)).toBe(12);
    expect(ageOn("2000-01-01", now)).toBe(26);
  });
  it("refuses under 13 and nonsense dates; accepts exactly 13", () => {
    const now = new Date(2026, 11, 16);
    expect(birthDateError("2013-12-17", now)).toMatch(/at least 13/);
    expect(birthDateError("2013-12-16", now)).toBeNull();
    expect(birthDateError("2020-02-31", now)).toMatch(/valid/);
    expect(birthDateError("", now)).toMatch(/valid/);
    expect(birthDateError("2030-01-01", now)).toMatch(/valid/);
  });
});

describe("what a parent's controls do on this device", () => {
  const own = { dailyLimit: 0, quietOn: false, quietFrom: "22:00", quietTo: "07:00" };
  it("uses the parent's limit and quiet hours when the teen has none", () => {
    expect(applyTeenTimeLimits(own, teenState())).toMatchObject({ dailyLimit: 60, quietOn: true, quietFrom: "21:00", quietTo: "06:30" });
  });
  it("lets the teen be stricter than the parent, never looser", () => {
    expect(applyTeenTimeLimits({ ...own, dailyLimit: 30 }, teenState()).dailyLimit).toBe(30);
    expect(applyTeenTimeLimits({ ...own, dailyLimit: 120 }, teenState()).dailyLimit).toBe(60);
  });
  it("changes nothing on an adult account or with no limit set", () => {
    expect(applyTeenTimeLimits(own, null)).toEqual(own);
    expect(applyTeenTimeLimits(own, teenState({ daily_limit_minutes: 0, quiet_on: false }))).toEqual(own);
  });
  it("keeps teens off More, and on Less unless a parent allows Standard", () => {
    expect(clampTeenLevel("more", teenState())).toBe("less");
    expect(clampTeenLevel("standard", teenState())).toBe("less");
    expect(clampTeenLevel("more", teenState({ content_level: "standard" }))).toBe("standard");
    expect(clampTeenLevel("less", teenState({ content_level: "standard" }))).toBe("less");
    expect(clampTeenLevel("more", null)).toBe("more");
  });
  it("reads the saved state from this device", () => {
    localStorage.setItem(TEEN_CACHE_KEY, JSON.stringify(teenState()));
    expect(clampTeenLevel("more")).toBe("less");
  });
});

describe("Supervision screen", () => {
  it("asks for a date of birth when there isn't one", async () => {
    rpc.mockResolvedValue({ data: [{ has_dob: false, is_teen: false, is_adult: false }], error: null });
    render(<SupervisionPanel />);
    expect(await screen.findByLabelText(/date of birth/i)).toBeTruthy();
    expect(screen.getByText(/can't change this later/i)).toBeTruthy();
  });

  it("teen: shows the protections and makes a one-time parent code", async () => {
    rpc.mockImplementation(async (fn: string) => fn === "my_age_status" ? { data: [{ has_dob: true, is_teen: true, is_adult: false }], error: null } : { data: "ABC123DEF456", error: null });
    tables.teen_controls = [{ daily_limit_minutes: 45, quiet_on: false, quiet_from: "22:00:00", quiet_to: "07:00:00", dm_policy: "following", content_level: "less" }];
    render(<SupervisionPanel />);
    expect(await screen.findByText(/extra protection/i)).toBeTruthy();
    expect(await screen.findByText(/Daily limit: 45 min/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /invite a parent/i }));
    expect((await screen.findByTestId("invite-code")).textContent).toBe("ABC123DEF456");
  });

  it("adult: links a teen with a code and shows the controls", async () => {
    rpc.mockImplementation(async (fn: string) => {
      if (fn === "my_age_status") return { data: [{ has_dob: true, is_teen: false, is_adult: true }], error: null };
      if (fn === "accept_parent_invite") { tables.parent_links = [{ teen_id: "t1" }]; return { data: "t1", error: null }; }
      return { data: null, error: null };
    });
    tables.profiles = [{ user_id: "t1", username: "kimani", display_name: "Kimani", avatar_url: null }];
    tables.teen_controls = [{ teen_id: "t1", daily_limit_minutes: 0, quiet_on: false, quiet_from: "22:00:00", quiet_to: "07:00:00", dm_policy: "following", content_level: "less" }];
    render(<SupervisionPanel />);
    const input = await screen.findByLabelText(/invite code/i);
    expect((screen.getByRole("button", { name: /link account/i }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "abc123def456" } });
    fireEvent.click(screen.getByRole("button", { name: /link account/i }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("accept_parent_invite", { _code: "ABC123DEF456" }));
    expect(await screen.findByLabelText(/controls for kimani/i)).toBeTruthy();
    expect(screen.getByText(/never read their messages/i)).toBeTruthy();
  });

  it("adult: saves new controls for a linked teen", async () => {
    rpc.mockImplementation(async (fn: string) => fn === "my_age_status" ? { data: [{ has_dob: true, is_teen: false, is_adult: true }], error: null } : { data: null, error: null });
    tables.parent_links = [{ teen_id: "t1" }];
    tables.profiles = [{ user_id: "t1", username: "kimani", display_name: "Kimani", avatar_url: null }];
    tables.teen_controls = [{ teen_id: "t1", daily_limit_minutes: 0, quiet_on: false, quiet_from: "22:00:00", quiet_to: "07:00:00", dm_policy: "following", content_level: "less" }];
    render(<SupervisionPanel />);
    await screen.findByLabelText(/controls for kimani/i);
    fireEvent.click(screen.getByRole("button", { name: "1 h" }));
    fireEvent.change(screen.getByLabelText(/who can message them/i), { target: { value: "none" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_teen_controls", expect.objectContaining({ _teen: "t1", _daily_limit: 60, _dm_policy: "none", _content_level: "less" })));
  });
});
