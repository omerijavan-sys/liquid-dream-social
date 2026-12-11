import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

// A tiny in-memory stand-in for the Supabase client: each table returns its rows, and writes are recorded.
const tables: Record<string, any[]> = {};
const writes: { op: string; table: string; row?: unknown }[] = [];
const rpcs: { fn: string; args: unknown }[] = [];
const query = (table: string): any => {
  let rows = [...(tables[table] ?? [])];
  const q: any = {
    select: () => q, order: () => q, limit: () => q, range: () => q, gte: () => q, neq: () => q, not: () => q, is: () => q, ilike: () => q, or: () => q,
    eq: (col: string, val: unknown) => { rows = rows.filter((r) => r[col] === undefined || r[col] === val); return q; },
    in: (col: string, vals: unknown[]) => { rows = rows.filter((r) => vals.includes(r[col])); return q; },
    maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    insert: (row: unknown) => { writes.push({ op: "insert", table, row }); return q; },
    upsert: (row: unknown) => { writes.push({ op: "upsert", table, row }); return q; },
    update: (row: unknown) => { writes.push({ op: "update", table, row }); return q; },
    delete: () => { writes.push({ op: "delete", table }); return q; },
    then: (res: (v: unknown) => void) => res({ data: rows, error: null, count: rows.length }),
  };
  return q;
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => query(t),
    rpc: (fn: string, args: unknown) => { rpcs.push({ fn, args }); return Promise.resolve({ data: null, error: null }); },
    auth: { getSession: async () => ({ data: { session: { user: { id: "owner" } } } }), getUser: async () => ({ data: { user: { id: "owner" } } }) },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: authUser }) }));
vi.mock("@/hooks/useRole", () => ({ useRoles: () => ({ roles: [], isAdmin: false, isModerator: false, isMinorAdmin: false, loading: false }) }));
const authUser = { id: "owner" };
vi.mock("@/utils/blocks", () => ({ getBlockedIds: async () => new Set<string>() }));
vi.mock("@/services/auroraChatAi", () => ({ askAurora: vi.fn(), previewForAI: vi.fn(), safetyNote: async () => null }));
vi.mock("@/components/AiTranslate", () => ({ default: () => null }));

import RichText, { extractHashtags } from "@/components/RichText";
import CommentsSection from "@/components/CommentsSection";
import { inQuietHours } from "@/features/settings/timeManagement";
import { isSaved, loadSaved, setSaved } from "@/lib/saves";

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  writes.length = 0;
  rpcs.length = 0;
  localStorage.clear();
});

describe("hashtags and mentions", () => {
  it("finds each tag once, lowercased", () => {
    expect(extractHashtags("Sunset #Nairobi vibes #nairobi #art_life, not#this? #KE254")).toEqual(["nairobi", "art_life", "this", "ke254"]);
  });

  it("turns #tags into links to the hashtag page", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<RichText text="Golden hour #Sunset." />} />
          <Route path="/tag/:tag" element={<p>tag page</p>} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "#Sunset" }));
    expect(screen.getByText("tag page")).toBeInTheDocument();
  });
});

describe("quiet mode hours", () => {
  const prefs = { dailyLimit: 0, quietOn: true, quietFrom: "22:00", quietTo: "07:00", breakReminder: false, usage: {} };
  const at = (h: number, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d; };
  it("covers a range that crosses midnight", () => {
    expect(inQuietHours(prefs, at(23))).toBe(true);
    expect(inQuietHours(prefs, at(3))).toBe(true);
    expect(inQuietHours(prefs, at(7))).toBe(false);
    expect(inQuietHours(prefs, at(12))).toBe(false);
    expect(inQuietHours({ ...prefs, quietOn: false }, at(23))).toBe(false);
  });
});

describe("comments", () => {
  beforeEach(() => {
    tables.post_comments = [
      { id: "c1", post_id: "p1", user_id: "fan", content: "first!", created_at: "2026-12-01T10:00:00Z", parent_id: null, pinned_at: null },
      { id: "c2", post_id: "p1", user_id: "owner", content: "thanks", created_at: "2026-12-01T10:05:00Z", parent_id: "c1", pinned_at: null },
      { id: "c3", post_id: "p1", user_id: "pal", content: "love it", created_at: "2026-12-01T11:00:00Z", parent_id: null, pinned_at: "2026-12-02T00:00:00Z" },
    ];
    tables.profiles = [{ user_id: "fan", username: "fan" }, { user_id: "owner", username: "owner" }, { user_id: "pal", username: "pal" }];
    tables.post_comment_likes = [{ comment_id: "c1", user_id: "pal" }];
  });

  it("puts pinned comments first and tucks replies under their comment", async () => {
    render(<MemoryRouter><CommentsSection postId="p1" postOwnerId="owner" /></MemoryRouter>);
    await screen.findByText("love it");
    const texts = screen.getAllByText(/first!|love it/).map((el) => el.textContent);
    expect(texts).toEqual(["love it", "first!"]);
    expect(screen.getByText("Pinned by author")).toBeInTheDocument();
    expect(screen.queryByText("thanks")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /View 1 reply/ }));
    expect(screen.getByText("thanks")).toBeInTheDocument();
    expect(screen.getByText("1 like")).toBeInTheDocument();
  });

  it("lets the post's owner pin, and replies attach to the parent comment", async () => {
    render(<MemoryRouter><CommentsSection postId="p1" postOwnerId="owner" /></MemoryRouter>);
    await screen.findByText("first!");
    fireEvent.click(screen.getAllByRole("button", { name: "Pin" })[0]);
    await waitFor(() => expect(rpcs).toContainEqual({ fn: "set_comment_pin", args: { p_comment: "c1", p_pinned: true } }));
    fireEvent.click(screen.getAllByRole("button", { name: "Reply" })[1]);
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "@fan same here" } });
    fireEvent.click(screen.getByRole("button", { name: "Post comment" }));
    await waitFor(() => expect(writes).toContainEqual({ op: "insert", table: "post_comments", row: { post_id: "p1", user_id: "owner", content: "@fan same here", parent_id: "c1" } }));
  });
});

describe("saved posts", () => {
  it("moves saves kept on the phone by older builds into the account", async () => {
    localStorage.setItem("primegram:savedPosts", JSON.stringify(["p9"]));
    tables.post_saves = [{ user_id: "owner", post_id: "p1" }];
    await loadSaved("owner");
    expect(isSaved("p1")).toBe(true);
    expect(isSaved("p9")).toBe(true);
    expect(writes).toContainEqual({ op: "upsert", table: "post_saves", row: [{ user_id: "owner", post_id: "p9" }] });
    expect(localStorage.getItem("primegram:savedPosts")).toBeNull();
    await setSaved("owner", "p1", false);
    expect(isSaved("p1")).toBe(false);
  });
});
