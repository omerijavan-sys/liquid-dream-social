import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const chain = (data: unknown): any => new Proxy(() => null, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => void) => res({ data, error: null }) : () => chain(data)), apply: () => chain(data) });
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => chain(null), rpc: () => chain(null), channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => {}, auth: { getSession: async () => ({ data: { session: null } }) }, storage: { from: () => ({}) } },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me", email: "a@b.co", user_metadata: {} }, savedAccounts: [], switchAccount: vi.fn(), removeSavedAccount: vi.fn(), saveCurrentAccount: vi.fn(), signOut: vi.fn() }) }));
vi.mock("@/hooks/useRole", () => ({ useRoles: () => ({ isAdmin: false }) }));

import SettingsPage from "@/pages/SettingsPage";

describe("settings main screen", () => {
  it("shows Instagram-style groups, filters with search, and keeps log out", async () => {
    render(<MemoryRouter><SettingsPage /></MemoryRouter>);
    expect(screen.getByText("Your account")).toBeInTheDocument();
    expect(screen.getByText("Who can see your content")).toBeInTheDocument();
    expect(screen.getByText("Account privacy")).toBeInTheDocument();
    expect(screen.getByText("Hidden words")).toBeInTheDocument();
    expect(screen.getByText("Close friends")).toBeInTheDocument();
    expect(screen.getByText(/^Log out/)).toBeInTheDocument();
    expect(screen.getByText("Add account")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search settings"), { target: { value: "wallet" } });
    expect(screen.getByText("Wallet")).toBeInTheDocument();
    expect(screen.queryByText("Account privacy")).toBeNull();
    fireEvent.change(screen.getByLabelText("Search settings"), { target: { value: "zzzz" } });
    expect(screen.getByText(/No settings match/)).toBeInTheDocument();
  });

  it("opens a screen straight from a link, like the profile menu's Time management", () => {
    render(<MemoryRouter initialEntries={["/settings?panel=time"]}><SettingsPage /></MemoryRouter>);
    expect(screen.getByText("Time management")).toBeInTheDocument();
    expect(screen.getByText("Daily limit")).toBeInTheDocument();
    expect(screen.getByLabelText("Quiet mode")).toBeInTheDocument();
  });

  it("keeps every Aurora setting behind one Aurora row and has no developer tools", async () => {
    render(<MemoryRouter><SettingsPage /></MemoryRouter>);
    expect(screen.queryByText(/Developer/i)).toBeNull();
    expect(screen.queryByText("Aurora Forge · Laboratory")).toBeNull();
    expect(screen.queryByText("Global Music Preferences")).toBeNull();
    fireEvent.click(screen.getByText("Voice, personality, hands-free, PC, calls and Crush"));
    expect(await screen.findByText("Aurora Forge · Laboratory", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText("Aurora Crush & Match")).toBeInTheDocument();
  });
});
