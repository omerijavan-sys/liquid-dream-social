import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const now = Date.now();
const at = (ms: number) => new Date(now - ms).toISOString();
const rows = [
  { id: "mine", user_id: "me", media_url: "https://x/me.jpg", created_at: at(500) },
  { id: "b1", user_id: "bob", media_url: "https://x/b.jpg", created_at: at(1000) },
  { id: "a1", user_id: "ann", media_url: "https://x/a.jpg", created_at: at(2000) },
];
const tables: Record<string, unknown[]> = {
  posts: rows,
  profiles: [
    { user_id: "me", display_name: "Me", avatar_url: null },
    { user_id: "ann", display_name: "Ann", avatar_url: null },
    { user_id: "bob", display_name: "Bob", avatar_url: null, username: "bob" },
  ],
  // I've already watched Bob's story; Bob has watched mine.
  story_views: [{ post_id: "b1", viewer_id: "bob", viewed_at: at(100) }],
};
const upserts: unknown[] = [];
const chain = (data: unknown): any => {
  const c: any = new Proxy(() => c, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => void) => res({ data, error: null }) : () => c) });
  return c;
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => {
      const c = chain(tables[t] ?? []);
      return new Proxy(c, { get: (target, k) => (k === "upsert" ? (row: unknown) => { upserts.push({ t, row }); return chain(null); } : target[k as never]) });
    },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: () => {},
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("@/lib/premium", () => ({ usePremium: () => ({ level: 0, premium: false, loading: false }) }));

import StoriesBar from "@/components/StoriesBar";

describe("story views", () => {
  it("puts people you haven't watched before people you have, and records a view when you open a story", async () => {
    render(<MemoryRouter><StoriesBar /></MemoryRouter>);
    await screen.findByText("Ann");
    // The mocked story_views row is for b1, so Bob counts as seen and moves after Ann.
    await waitFor(() => {
      const names = screen.getAllByText(/^(Me|Ann|Bob)$/).map((n) => n.textContent);
      expect(names).toEqual(["Me", "Ann", "Bob"]);
    });
    fireEvent.click(screen.getByText("Ann"));
    await screen.findByRole("dialog", { name: "Story viewer" });
    await waitFor(() => expect(upserts).toContainEqual({ t: "story_views", row: { post_id: "a1", viewer_id: "me" } }));
  });

  it("shows who has seen your own story instead of reactions", async () => {
    render(<MemoryRouter><StoriesBar /></MemoryRouter>);
    fireEvent.click(await screen.findByText("Me"));
    const seenBy = await screen.findByRole("button", { name: /Seen by 1/ });
    expect(screen.queryByLabelText("React ❤️")).toBeNull();
    fireEvent.click(seenBy);
    const list = await screen.findByRole("dialog", { name: "Story viewers" });
    expect(list).toHaveTextContent("bob");
  });
});
