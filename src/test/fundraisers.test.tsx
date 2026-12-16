import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const rpc = vi.fn();
const from = vi.fn();
const checkout = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("@/hooks/useRole", () => ({ useRoles: () => ({ isAdmin: false }) }));
vi.mock("@/lib/paystackCheckout", () => ({ paystackCheckout: (...a: unknown[]) => checkout(...a) }));
vi.mock("@/components/ReportDialog", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }));

import {
  daysLeft, daysLeftLabel, donationError, effectiveStatus, kes, organizerShare, progressPct, validateForm, type Fundraiser,
} from "@/features/fundraisers/fundraisers";
import FundraiserPage from "@/features/fundraisers/FundraiserPage";
import StartFundraiserPage from "@/features/fundraisers/StartFundraiserPage";

const DAY = 86_400_000;
const fr = (o: Partial<Fundraiser> = {}): Fundraiser => ({ id: "f1", organizer_id: "org", title: "School fees", story: "Raising school fees for the term.", goal_kes: 5000, ends_at: new Date(Date.now() + 10 * DAY).toISOString(), status: "active", raised_kes: 1250, donors_count: 3, created_at: "", ...o });

describe("fundraiser helpers", () => {
  it("progress is clamped between 0 and 100", () => {
    expect(progressPct(1250, 5000)).toBe(25);
    expect(progressPct(9000, 5000)).toBe(100);
    expect(progressPct(-5, 5000)).toBe(0);
    expect(progressPct(10, 0)).toBe(0);
  });
  it("an old end date counts as ended", () => {
    const now = Date.parse("2026-12-17T00:00:00Z");
    expect(effectiveStatus({ status: "active", ends_at: "2026-12-16T00:00:00Z" }, now)).toBe("ended");
    expect(effectiveStatus({ status: "active", ends_at: "2026-12-20T00:00:00Z" }, now)).toBe("active");
    expect(effectiveStatus({ status: "paused", ends_at: "2026-12-20T00:00:00Z" }, now)).toBe("paused");
    expect(daysLeft("2026-12-20T00:00:00Z", now)).toBe(3);
    expect(daysLeftLabel({ status: "active", ends_at: "2026-12-17T10:00:00Z" }, now)).toBe("Ends today");
    expect(daysLeftLabel({ status: "active", ends_at: "2026-12-20T00:00:00Z" }, now)).toBe("3 days left");
    expect(daysLeftLabel({ status: "paused", ends_at: "2026-12-20T00:00:00Z" }, now)).toBe("Paused");
  });
  it("validates the form like the server", () => {
    const ok = { title: "School fees", story: "Raising school fees for the term.", goal: "5000", days: "30" };
    expect(validateForm(ok)).toBeNull();
    expect(validateForm({ ...ok, title: "ab" })).toMatch(/title/);
    expect(validateForm({ ...ok, story: "short" })).toMatch(/story/);
    expect(validateForm({ ...ok, goal: "500" })).toMatch(/goal/);
    expect(validateForm({ ...ok, goal: "2000000" })).toMatch(/goal/);
    expect(validateForm({ ...ok, days: "0" })).toMatch(/days/);
    expect(validateForm({ ...ok, days: "91" })).toMatch(/days/);
  });
  it("checks donation amounts and the organizer's share", () => {
    expect(donationError(49)).toMatch(/smallest/);
    expect(donationError(NaN)).toMatch(/smallest/);
    expect(donationError(50)).toBeNull();
    expect(donationError(150001)).toMatch(/most/);
    expect(organizerShare(1000)).toBe(900);
    expect(organizerShare(50)).toBe(45);
    expect(kes(1234.6)).toBe("KES 1,235");
  });
});

const one = (row: unknown) => { const q: Record<string, unknown> = {}; q.select = () => q; q.eq = () => q; q.in = () => Promise.resolve({ data: [] }); q.maybeSingle = () => Promise.resolve({ data: row }); return q; };
const mount = (id = "f1") => render(<MemoryRouter initialEntries={[`/fundraisers/${id}`]}><Routes><Route path="/fundraisers/:id" element={<FundraiserPage />} /></Routes></MemoryRouter>);

describe("FundraiserPage", () => {
  beforeEach(() => {
    rpc.mockReset(); from.mockReset(); checkout.mockReset();
    rpc.mockImplementation((name: string) => name === "fundraiser_donors"
      ? Promise.resolve({ data: [{ donor_id: null, amount_kes: 250, message: "secret msg", created_at: "" }, { donor_id: "d1", amount_kes: 500, message: null, created_at: "" }] })
      : Promise.resolve({ data: null }));
  });
  const setRow = (row: unknown) => from.mockImplementation((t: string) => t === "fundraisers" ? one(row) : { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { display_name: "Amina", username: "amina" } }) }), in: () => Promise.resolve({ data: [{ user_id: "d1", username: "joe", display_name: "Joe" }] }) }) });

  it("shows progress, anonymous donors without a name, and starts a donation to the right fundraiser", async () => {
    setRow(fr());
    checkout.mockResolvedValue(undefined);
    mount();
    expect(await screen.findByText("School fees")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
    expect(await screen.findByText("Anonymous")).toBeTruthy();
    expect(await screen.findByText("Joe")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Donate" }));
    fireEvent.click(await screen.findByRole("button", { name: "1,000 KES" }));
    fireEvent.click(screen.getByLabelText("Donate anonymously"));
    fireEvent.click(screen.getByRole("button", { name: /Donate KES 1,000/ }));
    await waitFor(() => expect(checkout).toHaveBeenCalledWith(expect.objectContaining({ payment_type: "fundraiser", fundraiser_id: "f1", amount_kes: 1000, anonymous: true, method: "mpesa" })));
  });

  it("refuses a donation below the minimum before opening payment", async () => {
    setRow(fr());
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Donate" }));
    fireEvent.change(await screen.findByLabelText("Custom amount"), { target: { value: "20" } });
    expect((screen.getByRole("button", { name: /^Donate/ , hidden: false }) as HTMLButtonElement)).toBeTruthy();
    const pay = screen.getAllByRole("button").find(b => /Donate KES 20/.test(b.textContent ?? "")) as HTMLButtonElement;
    expect(pay.disabled).toBe(true);
    expect(checkout).not.toHaveBeenCalled();
  });

  it("an ended or paused fundraiser has no Donate button", async () => {
    setRow(fr({ status: "paused" }));
    mount();
    expect(await screen.findByText(/paused while the Primegram team reviews/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Donate" })).toBeNull();
  });

  it("the organizer can end it but not donate", async () => {
    setRow(fr({ organizer_id: "me" }));
    mount();
    expect(await screen.findByRole("button", { name: "End fundraiser" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Donate" })).toBeNull();
  });
});

describe("StartFundraiserPage", () => {
  beforeEach(() => { rpc.mockReset(); });
  it("says why you can't start one and shows no form", async () => {
    rpc.mockResolvedValue({ data: "Set up payouts first, so donations can go straight to you." });
    render(<MemoryRouter><StartFundraiserPage /></MemoryRouter>);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start fundraiser" })).toBeNull();
  });
  it("creates a fundraiser when eligible", async () => {
    rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "my_fundraiser_eligibility" ? null : "new-id" }));
    render(<MemoryRouter><StartFundraiserPage /></MemoryRouter>);
    const start = await screen.findByRole("button", { name: "Start fundraiser" }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    const [title, story, goal] = [screen.getByLabelText(/Title/), screen.getByLabelText(/Your story/), screen.getByLabelText(/Goal/)];
    fireEvent.change(title, { target: { value: "School fees" } });
    fireEvent.change(story, { target: { value: "Raising school fees for the term." } });
    fireEvent.change(goal, { target: { value: "5000" } });
    expect(start.disabled).toBe(false);
    fireEvent.click(start);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_fundraiser", { _title: "School fees", _story: "Raising school fees for the term.", _goal: 5000, _days: 30 }));
  });
});
