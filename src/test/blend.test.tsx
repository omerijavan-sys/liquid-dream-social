import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const rpc = vi.fn();
const from = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }));
vi.mock("@/components/HomeReelCard", () => ({ default: ({ reel }: { reel: { caption: string } }) => <div>{reel.caption}</div> }));

import { appendUnique, blendLabel, blendStatus, otherMember, pairFilter, type BlendReel, type BlendRow } from "@/features/blend/blend";
import BlendButton from "@/features/blend/BlendButton";
import BlendsPage from "@/features/blend/BlendsPage";
import BlendFeedPage from "@/features/blend/BlendFeedPage";

const row = (o: Partial<BlendRow> = {}): BlendRow => ({ id: "b1", user_a: "me", user_b: "zed", invited_by: "me", status: "pending", created_at: "2026-12-17T00:00:00Z", ...o });
const reel = (id: string, both = false): BlendReel => ({ id, user_id: "c", video_url: "v", thumbnail_url: null, caption: `cap ${id}`, likes_count: 0, created_at: "", both_like: both, profile: null });

describe("blend helpers", () => {
  it("reads the status from my side", () => {
    expect(blendStatus(null, "me")).toBe("none");
    expect(blendStatus(row(), "me")).toBe("sent");
    expect(blendStatus(row({ invited_by: "zed" }), "me")).toBe("incoming");
    expect(blendStatus(row({ status: "active" }), "me")).toBe("active");
    expect(blendLabel("none")).toBe("Start a Blend");
    expect(blendLabel("active")).toBe("Open Blend");
  });
  it("finds the other member and orders the pair", () => {
    expect(otherMember(row(), "me")).toBe("zed");
    expect(otherMember(row(), "zed")).toBe("me");
    expect(pairFilter("zed", "me")).toBe("and(user_a.eq.me,user_b.eq.zed)");
  });
  it("never repeats a reel when loading more", () => {
    expect(appendUnique([reel("1"), reel("2")], [reel("2"), reel("3")]).map(r => r.id)).toEqual(["1", "2", "3"]);
  });
});

const listQuery = (rows: unknown[]) => { const q: Record<string, unknown> = {}; q.select = () => q; q.order = () => Promise.resolve({ data: rows, error: null }); q.in = () => Promise.resolve({ data: [{ user_id: "zed", username: "zed", display_name: "Zed", avatar_url: null }] }); q.or = () => q; q.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null }); return q; };

describe("Blend screens", () => {
  beforeEach(() => { rpc.mockReset(); from.mockReset(); });

  it("the chat button sends an invite only when you tap it", async () => {
    from.mockReturnValue(listQuery([]));
    rpc.mockResolvedValue({ data: "b1", error: null });
    render(<MemoryRouter><BlendButton otherId="zed" /></MemoryRouter>);
    const btn = await screen.findByRole("button", { name: "Start a Blend" });
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(btn);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("invite_blend", { _user: "zed" }));
  });

  it("shows invites and lets you accept or decline", async () => {
    from.mockImplementation((t: string) => t === "blends" ? listQuery([row({ invited_by: "zed" })]) : listQuery([]));
    rpc.mockResolvedValue({ data: null, error: null });
    render(<MemoryRouter><BlendsPage /></MemoryRouter>);
    expect(await screen.findByText(/invited you to a Blend/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("answer_blend", { _id: "b1", _accept: true }));
  });

  it("the feed marks shared reels and says nothing about whose taste the others are", async () => {
    from.mockReturnValue(listQuery([]));
    rpc.mockResolvedValue({ data: [{ ...reel("1", true), profile: undefined }, { ...reel("2", false), profile: undefined }], error: null });
    render(<MemoryRouter initialEntries={["/blend/b1"]}><Routes><Route path="/blend/:id" element={<BlendFeedPage />} /></Routes></MemoryRouter>);
    expect(await screen.findByText("cap 1")).toBeTruthy();
    expect(screen.getAllByText("You both like this")).toHaveLength(1);
    expect(screen.queryByText(/likes/i)).toBeNull();
  });

  it("shows a friendly empty state", async () => {
    from.mockReturnValue(listQuery([]));
    rpc.mockResolvedValue({ data: [], error: null });
    render(<MemoryRouter initialEntries={["/blend/b1"]}><Routes><Route path="/blend/:id" element={<BlendFeedPage />} /></Routes></MemoryRouter>);
    expect(await screen.findByText("Nothing to blend yet")).toBeTruthy();
  });
});
