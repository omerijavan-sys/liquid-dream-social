import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null }) }) }) }) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => authValue }));
const authValue = { user: { id: "me" } };
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
let teen = false;
vi.mock("@/features/teen/teen", () => ({ readTeenState: () => (teen ? { isTeen: true } : null) }));
vi.mock("@/features/measure/flags", () => ({ useFlag: () => true }));
vi.mock("@/features/referrals/referral", () => ({ inviteLink: (c: string) => `https://x/invite/${c}`, useReferral: () => ({ code: undefined }) }));

import { fromPicker, hashContacts, normalizeEmail, normalizePhone, parseContacts, sha256Hex } from "@/features/contacts/hash";
import FindFriendsPage from "@/features/contacts/FindFriendsPage";

describe("contact cleaning", () => {
  it("turns local and international numbers into +country form", () => {
    expect(normalizePhone("0712 345 678")).toBe("+254712345678");
    expect(normalizePhone("0112345678")).toBe("+254112345678");
    expect(normalizePhone("712345678")).toBe("+254712345678");
    expect(normalizePhone("254712345678")).toBe("+254712345678");
    expect(normalizePhone("+254 712-345-678")).toBe("+254712345678");
    expect(normalizePhone("00447911123456")).toBe("+447911123456");
    expect(normalizePhone("+1 (415) 555-2671")).toBe("+14155552671");
  });
  it("rejects things that aren't numbers", () => {
    for (const bad of ["", "abc", "123", "+0123456789", "+1234567890123456789"]) expect(normalizePhone(bad)).toBeNull();
  });
  it("cleans emails", () => {
    expect(normalizeEmail("  Friend@Example.COM ")).toBe("friend@example.com");
    expect(normalizeEmail("nope")).toBeNull();
    expect(normalizeEmail("a@b")).toBeNull();
  });
  it("reads a pasted list and removes duplicates", () => {
    expect(parseContacts("0712345678\n+254712345678, Bob@x.com;bob@x.com\njunk\n")).toEqual(["+254712345678", "bob@x.com"]);
  });
  it("reads the phone's contact picker", () => {
    expect(fromPicker([{ tel: ["0712345678"], email: ["A@b.co"] }, { tel: ["x"] }, {}])).toEqual(["+254712345678", "a@b.co"]);
  });
  it("hashes the same way the server expects", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const h = await hashContacts(["+254712345678", "+254712345678", "a@b.co"]);
    expect(h).toHaveLength(2);
    expect(h.every(x => /^[0-9a-f]{64}$/.test(x))).toBe(true);
  });
  it("sends at most 500 at a time", async () => {
    expect(await hashContacts(Array.from({ length: 700 }, (_, i) => `x${i}@a.co`))).toHaveLength(500);
  });
});

const page = () => render(<MemoryRouter><FindFriendsPage /></MemoryRouter>);
const status = (s: Record<string, boolean>) => rpc.mockImplementation((fn: string) => (fn === "contact_status" ? Promise.resolve({ data: s, error: null }) : Promise.resolve({ data: null, error: null })));

describe("FindFriendsPage", () => {
  beforeEach(() => { rpc.mockReset(); teen = false; });
  it("is closed to teens and asks the server nothing", async () => {
    teen = true;
    page();
    expect(await screen.findByText(/isn't available for teen accounts/)).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("is closed to people without a birthday on file", async () => {
    status({ adult: false, phone: true, email: false, on: false });
    page();
    expect(await screen.findByText(/is for adults/)).toBeTruthy();
  });
  it("won't switch on without a verified phone or email", async () => {
    status({ adult: true, phone: false, email: false, on: false });
    page();
    const sw = await screen.findByRole("switch", { name: "Let friends find me" });
    expect((sw as HTMLButtonElement).disabled).toBe(true);
  });
  it("opts in, then sends only hashes and lists matches", async () => {
    rpc.mockImplementation((fn: string, args: Record<string, unknown>) => {
      if (fn === "contact_status") return Promise.resolve({ data: { adult: true, phone: true, email: false, on: false }, error: null });
      if (fn === "set_discoverable") return Promise.resolve({ data: true, error: null });
      if (fn === "find_contacts") return Promise.resolve({ data: [{ user_id: "u1", username: "amina", display_name: "Amina", avatar_url: null, is_verified: false }], error: null, args });
      return Promise.resolve({ data: null, error: null });
    });
    page();
    fireEvent.click(await screen.findByRole("switch", { name: "Let friends find me" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_discoverable", { _on: true }));
    fireEvent.change(await screen.findByLabelText("Phone numbers or emails"), { target: { value: "0712345678\nfriend@x.com" } });
    fireEvent.click(screen.getByText("Search"));
    expect(await screen.findByText("Amina")).toBeTruthy();
    const call = rpc.mock.calls.find(c => c[0] === "find_contacts")!;
    const sent = (call[1] as { _hashes: string[] })._hashes;
    expect(sent).toHaveLength(2);
    expect(sent.join(" ")).not.toMatch(/0712|254712|friend/);
  });
});
