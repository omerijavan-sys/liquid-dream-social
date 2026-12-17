import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

const rpc = vi.fn();
const rows: Record<string, unknown[]> = { appeals: [], moderation_actions: [] };
vi.mock("@/integrations/supabase/client", () => {
  const chain = (t: string) => { const c: Record<string, unknown> = {}; for (const m of ["select", "order", "limit", "eq", "in"]) c[m] = () => c; c.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: rows[t] ?? [], error: null }).then(r); return c; };
  return { supabase: { rpc: (...a: unknown[]) => (a[0] === "am_i_banned" ? Promise.resolve({ data: true }) : rpc(...a)), from: (t: string) => chain(t), auth: { signOut: vi.fn() } } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }));

import { appealError, canAppealRemoval, type Appeal, type RemovalAction } from "@/features/safety/appeals";
import BanGate from "@/components/BanGate";

const action = (over: Partial<RemovalAction> = {}): RemovalAction => ({ id: "a1", source_table: "posts", reason: "spam", snapshot: null, restored: false, created_at: new Date().toISOString(), ...over });

describe("appeal rules", () => {
  it("needs a real message", () => {
    expect(appealError("short")).toMatch(/at least/);
    expect(appealError("x".repeat(1001))).toMatch(/under/);
    expect(appealError("  This was my own shop page  ")).toBeNull();
  });
  it("allows one appeal inside the window and none after a restore", () => {
    const now = Date.now();
    expect(canAppealRemoval(action(), [], now)).toBe(true);
    expect(canAppealRemoval(action({ restored: true }), [], now)).toBe(false);
    expect(canAppealRemoval(action(), [{ action_id: "a1" } as Appeal], now)).toBe(false);
    expect(canAppealRemoval(action({ created_at: new Date(now - 31 * 86_400_000).toISOString() }), [], now)).toBe(false);
  });
});

describe("BanGate appeals", () => {
  beforeEach(() => { rpc.mockReset(); rows.appeals = []; });
  it("sends a ban appeal", async () => {
    rpc.mockResolvedValue({ data: "id", error: null });
    render(<BanGate />);
    const box = await screen.findByLabelText("Appeal message");
    fireEvent.click(screen.getByText("Appeal this decision"));
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "I was hacked and did not send that." } });
    fireEvent.click(screen.getByText("Appeal this decision"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("submit_appeal", { _kind: "ban", _action: null, _message: "I was hacked and did not send that." }));
  });
  it("shows the status instead of the form once appealed", async () => {
    rows.appeals = [{ id: "p", kind: "ban", action_id: null, status: "reversed", reply: "Welcome back", message: "m", user_id: "me", created_at: "" }];
    render(<BanGate />);
    expect(await screen.findByText("Reversed in your favour")).toBeTruthy();
    expect(screen.getByText("Welcome back")).toBeTruthy();
    expect(screen.queryByLabelText("Appeal message")).toBeNull();
  });
});
