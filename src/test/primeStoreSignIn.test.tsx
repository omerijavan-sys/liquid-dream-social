import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readStoreRequest, returnAddress } from "@/features/connect/storeSignIn";
import StoreDevelopers from "@/features/connect/StoreDevelopers";
import type { StoreDeveloper } from "@/features/connect/storeDevelopers";
import ConnectPage, { Allow, MyApps } from "@/pages/ConnectPage";

const auth = vi.hoisted(() => ({ current: { user: null as null | { id: string; is_anonymous?: boolean }, loading: false } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth.current }));
vi.mock("@/features/shared/ui", () => ({
  rpc: vi.fn(async () => ({ data: null, error: null })),
  table: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { display_name: "Sample Person", username: "sample", avatar_url: null, is_verified: true } }) }) }) }),
}));

const challenge = "c".repeat(43);
const state = "s".repeat(22);
const query = (more: Record<string, string> = {}) => new URLSearchParams({ app: "prime-store", channel: "web", state, challenge, ...more });
const withClient = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);

afterEach(() => { cleanup(); auth.current = { user: null, loading: false }; });

describe("the sign-in link", () => {
  it("reads a complete link", () => {
    expect(readStoreRequest(query())).toEqual({ channel: "web", state, challenge });
    expect(readStoreRequest(query({ channel: "android" }))?.channel).toBe("android");
  });

  it("refuses anything incomplete or odd", () => {
    const bad: Record<string, string>[] = [{ app: "other" }, { channel: "ios" }, { channel: "__proto__" }, { state: "short" }, { state: `${state}&x=1` }, { challenge: "abc" }, { challenge: `${challenge}=` }];
    for (const more of bad) expect(readStoreRequest(query(more))).toBeNull();
    expect(readStoreRequest(new URLSearchParams())).toBeNull();
  });

  it("only ever answers to Prime Store", () => {
    const sneaky = query({ redirect_uri: "https://evil.example", next: "https://evil.example" });
    const request = readStoreRequest(sneaky)!;
    expect(returnAddress(request, { code: "a&b#c" })).toBe(`https://aurora-empire.vercel.app/store.html#signin&code=a%26b%23c&state=${state}`);
    expect(returnAddress({ ...request, channel: "android" }, { error: "cancelled" })).toBe(`primestore://signin?error=cancelled&state=${state}`);
  });
});

describe("allowing Prime Store", () => {
  const request = { channel: "web" as const, state, challenge };

  it("says who is signing in and what is shared, and does nothing until Allow", async () => {
    const approve = vi.fn(async () => "the-code");
    const go = vi.fn();
    withClient(<Allow request={request} userId="u1" go={go} approve={approve} />);
    expect(await screen.findByText("Sample Person")).toBeInTheDocument();
    expect(screen.getByText("@sample")).toBeInTheDocument();
    expect(screen.getByText(/never gets your password/)).toBeInTheDocument();
    expect(approve).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith(`https://aurora-empire.vercel.app/store.html#signin&code=the-code&state=${state}`));
    expect(approve).toHaveBeenCalledWith(challenge);
    expect(screen.getByRole("link", { name: "Return to Prime Store" })).toHaveAttribute("href", expect.stringContaining("code=the-code"));
  });

  it("goes back without a code on Cancel", async () => {
    const approve = vi.fn(async () => "the-code");
    const go = vi.fn();
    withClient(<Allow request={{ ...request, channel: "android" }} userId="u1" go={go} approve={approve} />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(go).toHaveBeenCalledWith(`primestore://signin?error=cancelled&state=${state}`);
    expect(approve).not.toHaveBeenCalled();
  });

  it("shows why it could not", async () => {
    const go = vi.fn();
    withClient(<Allow request={request} userId="u1" go={go} approve={async () => { throw new Error("This account is suspended"); }} />);
    await screen.findByText("Sample Person");
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This account is suspended");
    expect(go).not.toHaveBeenCalled();
  });

  it("lists connected apps and disconnects them", async () => {
    const remove = vi.fn(async () => {});
    withClient(<MyApps load={async () => [{ app: "prime-store", devices: 2, last_used_at: "2026-11-30T09:00:00Z" }]} remove={remove} />);
    expect(await screen.findByText("Prime Store")).toBeInTheDocument();
    expect(screen.getByText(/2 devices/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(remove).toHaveBeenCalled());
  });
});

describe("the /connect page", () => {
  const Where = () => { const l = useLocation(); return <p>at {l.pathname + l.search}</p>; };
  const open = () => render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/connect?${query()}`]}>
        <Routes><Route path="/connect" element={<ConnectPage />} /><Route path="/auth" element={<Where />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  it("sends signed-out people to sign in first", async () => {
    window.history.pushState({}, "", `/connect?${query()}`);
    open();
    expect(await screen.findByText(`at /auth?next=${encodeURIComponent(`/connect?${query()}`)}`)).toBeInTheDocument();
  });

  it("treats a guest session as signed out", async () => {
    auth.current = { user: { id: "u1", is_anonymous: true }, loading: false };
    open();
    expect(await screen.findByText(/at \/auth\?next=/)).toBeInTheDocument();
  });

  it("asks a signed-in person to allow it", async () => {
    auth.current = { user: { id: "u1" }, loading: false };
    open();
    expect(await screen.findByRole("button", { name: "Allow" })).toBeInTheDocument();
  });
});

describe("Prime Store developers in the admin tab", () => {
  const developer = (more: Partial<StoreDeveloper>): StoreDeveloper => ({
    user_id: "u1", developer_name: "Sample Studio", contact_email: "dev@example.com", website: "https://example.com", about: "We make sample apps for testing only.",
    status: "pending", review_note: null, created_at: "2026-11-30T09:00:00Z", updated_at: "2026-11-30T09:00:00Z", username: "sample", display_name: "Sample", avatar_url: null, ...more,
  });
  const show = (props: Partial<Parameters<typeof StoreDevelopers>[0]>) =>
    render(<QueryClientProvider client={new QueryClient()}><StoreDevelopers glass="" {...props} /></QueryClientProvider>);

  it("offers the choices that fit and sends the note with the decision", async () => {
    const review = vi.fn(async () => {});
    show({ review, load: async () => [developer({}), developer({ user_id: "u2", developer_name: "Second", status: "approved" }), developer({ user_id: "u3", developer_name: "Third", status: "rejected", website: "javascript:alert(1)" })] });
    await screen.findByText("1 waiting for you.");
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((r) => within(r).getAllByRole("button").map((b) => b.textContent))).toEqual([["Reject", "Approve"], ["Withdraw approval"], ["Approve"]]);
    expect(within(rows[2]).queryByRole("link", { name: /javascript/ })).toBeNull();
    fireEvent.change(within(rows[0]).getByRole("textbox"), { target: { value: "Welcome" } });
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(review).toHaveBeenCalledWith(expect.objectContaining({ user_id: "u1", updated_at: "2026-11-30T09:00:00Z" }), "approved", "Welcome"));
  });

  it("explains an empty list and a failed load", async () => {
    show({ load: async () => [] });
    expect(await screen.findByText(/Nobody has registered yet/)).toBeInTheDocument();
    cleanup();
    show({ load: async () => { throw new Error("Only Primegram admins can see this."); } });
    expect(await screen.findByText("Only Primegram admins can see this.")).toBeInTheDocument();
  });
});
