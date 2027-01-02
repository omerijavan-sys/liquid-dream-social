import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const rpc = vi.fn();
const from = vi.fn();
const upload = vi.fn();
const remove = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a), storage: { from: () => ({ upload: (...a: unknown[]) => upload(...a), remove: (...a: unknown[]) => remove(...a) }) } },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }));
vi.mock("recharts", () => ({ ResponsiveContainer: ({ children }: { children: unknown }) => <div>{children as never}</div>, BarChart: () => null, Bar: () => null, XAxis: () => null, Tooltip: () => null }));

import { dailySeries, kindLabel, kes, summarize, type EarningRow } from "@/features/creator/earnings";
import { CATEGORIES, formError, parseLinks, reviewRequest, submitRequest, verificationError } from "@/features/creator/verification";
import EarningsPage from "@/features/creator/EarningsPage";
import VerificationRequestPage from "@/features/creator/VerificationRequestPage";

const row = (o: Partial<EarningRow> = {}): EarningRow => ({ day: "2026-12-16", kind: "tip", gross_kes: 100, net_kes: 90, fee_kes: 10, n: 1, ...o });
const chain = (data: unknown) => { const c: Record<string, unknown> = {}; for (const k of ["select", "eq", "neq", "order", "limit"]) c[k] = () => c; c.then = (r: (v: unknown) => void) => r({ data, error: null }); return c; };
const pdf = (size = 1000, type = "application/pdf") => new File([new Uint8Array(size)], "id.pdf", { type });
const photo = () => new File([new Uint8Array(100)], "me.jpg", { type: "image/jpeg" });
const form = { category: "creator", fullName: "Ada Lovelace", links: "https://example.com/ada", note: "", docType: "passport", file: pdf(), back: null, selfie: photo() };

beforeEach(() => { rpc.mockReset(); from.mockReset(); upload.mockReset(); remove.mockReset(); });

describe("earnings helpers", () => {
  it("adds up totals and ranks kinds by what they earned", () => {
    const s = summarize([row(), row({ kind: "gift", gross_kes: 50, net_kes: 47.5, fee_kes: 2.5 }), row({ kind: "tip", gross_kes: 200, net_kes: 180, fee_kes: 20, n: 2 })]);
    expect(s).toMatchObject({ gross: 350, net: 317.5, fee: 32.5, count: 4 });
    expect(s.byKind.map(k => k.kind)).toEqual(["tip", "gift"]);
    expect(s.byKind[0]).toMatchObject({ net: 270, n: 3 });
  });
  it("copes with numbers that arrive as strings and with no rows", () => {
    expect(summarize([row({ gross_kes: "100.50" as never, net_kes: "90.45" as never, fee_kes: "10.05" as never })]).net).toBe(90.45);
    expect(summarize([])).toMatchObject({ gross: 0, net: 0, count: 0, byKind: [] });
  });
  it("makes one bar per day, filling quiet days with zero", () => {
    const now = new Date(2026, 11, 16, 15, 0);
    const s = dailySeries([row({ day: "2026-12-16" }), row({ day: "2026-12-14", net_kes: 10 }), row({ day: "2026-12-14", net_kes: 5 })], 4, now);
    expect(s).toEqual([{ day: "2026-12-13", net: 0 }, { day: "2026-12-14", net: 15 }, { day: "2026-12-15", net: 0 }, { day: "2026-12-16", net: 90 }]);
  });
  it("names kinds and formats money", () => {
    expect(kindLabel("wallet_tip")).toBe("Wallet tips");
    expect(kindLabel("new_thing")).toBe("new thing");
    expect(kes(1234.5)).toBe("KES 1,234.5");
  });
});

describe("verification helpers", () => {
  it("splits links on lines and commas", () => {
    expect(parseLinks("https://a.com\n https://b.com ,https://c.com\n\n")).toEqual(["https://a.com", "https://b.com", "https://c.com"]);
  });
  it("accepts a good form and explains a bad one", () => {
    expect(formError(form)).toBeNull();
    expect(formError({ ...form, category: "nope" })).toMatch(/category/i);
    expect(formError({ ...form, fullName: " a " })).toMatch(/full name/i);
    expect(formError({ ...form, file: null })).toMatch(/ID/);
    expect(formError({ ...form, docType: "national_id" })).toMatch(/back/i);
    expect(formError({ ...form, selfie: null })).toMatch(/holding/);
    expect(formError({ ...form, file: pdf(10, "text/plain") })).toMatch(/JPG/);
    expect(formError({ ...form, file: pdf(5 * 1024 * 1024 + 1) })).toMatch(/5 MB/);
    expect(formError({ ...form, links: "http://insecure.com" })).toMatch(/https/);
    expect(formError({ ...form, links: Array.from({ length: 6 }, (_, i) => `https://a.com/${i}`).join("\n") })).toMatch(/up to 5/);
    expect(formError({ ...form, note: "x".repeat(501) })).toMatch(/500/);
    expect(CATEGORIES.length).toBe(5);
  });
  it("sends the document first, then the request", async () => {
    upload.mockResolvedValue({ error: null }); rpc.mockResolvedValue({ data: "rid", error: null });
    await submitRequest("me", form);
    expect(upload.mock.calls[0][0]).toMatch(/^me\/\d+-front\.pdf$/);
    expect(rpc).toHaveBeenCalledWith("submit_verification_request", expect.objectContaining({ _category: "creator", _full_name: "Ada Lovelace", _links: ["https://example.com/ada"], _note: null }));
    expect(remove).not.toHaveBeenCalled();
  });
  it("deletes the uploaded ID when the server refuses the request", async () => {
    upload.mockResolvedValue({ error: null }); remove.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: null, error: { message: "Your request is being reviewed" } });
    await expect(submitRequest("me", form)).rejects.toThrow(/being reviewed/);
    expect(remove).toHaveBeenCalledTimes(1);
  });
  it("never uploads when the form is wrong", async () => {
    await expect(submitRequest("me", { ...form, fullName: "" })).rejects.toThrow(/full name/i);
    expect(upload).not.toHaveBeenCalled();
  });
  it("an admin decision deletes the ID the server returns", async () => {
    remove.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: "u1/123.jpg", error: null });
    await reviewRequest("r1", true, "");
    expect(rpc).toHaveBeenCalledWith("review_verification", { _id: "r1", _approve: true, _reason: null });
    expect(remove).toHaveBeenCalledWith(["u1/123.jpg"]);
  });
  it("shows short server messages and hides long ones", () => {
    expect(verificationError(new Error("Tell the person why"))).toBe("Tell the person why");
    expect(verificationError(new Error("x".repeat(300)))).toMatch(/Something went wrong/);
  });
});

describe("EarningsPage", () => {
  it("shows the total, the breakdown and recent payments", async () => {
    rpc.mockResolvedValue({ data: [row(), row({ kind: "fundraiser", gross_kes: 200, net_kes: 180, fee_kes: 20 })], error: null });
    from.mockImplementation(() => chain([{ reference: "r1", payment_type: "tip", item: "Tip", gross_kes: 100, creator_net_kes: 90, created_at: "2026-12-16T10:00:00Z" }]));
    render(<MemoryRouter><EarningsPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId("net-total").textContent).toBe("KES 270"));
    expect(screen.getByText("Fundraisers")).toBeTruthy();
    expect(await screen.findByText("+KES 90")).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("creator_earnings", { _days: 30 });
  });
  it("says so when nothing was earned", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    from.mockImplementation(() => chain([]));
    render(<MemoryRouter><EarningsPage /></MemoryRouter>);
    expect(await screen.findByText(/Nothing earned in the last 30 days/)).toBeTruthy();
  });
});

describe("VerificationRequestPage", () => {
  it("tells you why you can't apply instead of showing the form", async () => {
    rpc.mockResolvedValue({ data: "Verify your email or phone number first", error: null });
    from.mockImplementation(() => chain([]));
    render(<MemoryRouter><VerificationRequestPage /></MemoryRouter>);
    expect(await screen.findByText("Verify your email or phone number first")).toBeTruthy();
    expect(screen.queryByText("Send request")).toBeNull();
  });
  it("shows the form when allowed, and the last decline reason", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    from.mockImplementation(() => chain([{ id: "r1", status: "rejected", reason: "Blurry document", created_at: "" }]));
    render(<MemoryRouter><VerificationRequestPage /></MemoryRouter>);
    expect(await screen.findByText("Send request")).toBeTruthy();
    expect(screen.getByText(/Blurry document/)).toBeTruthy();
  });
  it("shows a waiting message while a request is pending", async () => {
    rpc.mockResolvedValue({ data: "Your request is being reviewed", error: null });
    from.mockImplementation(() => chain([{ id: "r1", status: "pending", reason: null, created_at: "" }]));
    render(<MemoryRouter><VerificationRequestPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByText(/being reviewed/).length).toBeGreaterThan(0));
    expect(screen.queryByText("Send request")).toBeNull();
  });
});
