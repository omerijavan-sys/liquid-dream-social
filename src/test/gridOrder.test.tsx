import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { cellFromPoint, moveItem, orderProfilePosts, saveGridOrder, withGridOrder } from "@/features/profile/gridOrder";
import ReorderGrid from "@/features/profile/ReorderGrid";

const post = (id: string, over: Record<string, unknown> = {}) => ({ id, created_at: `2026-12-${String(10 + Number(id.slice(1))).padStart(2, "0")}T00:00:00Z`, ...over });

describe("profile grid order", () => {
  it("is newest first when nothing was reordered", () => {
    expect(orderProfilePosts([post("p1"), post("p3"), post("p2")]).map(p => p.id)).toEqual(["p3", "p2", "p1"]);
  });
  it("keeps pinned first, then new posts, then the owner's order", () => {
    const list = [
      post("p1", { grid_order: 2 }), post("p2", { grid_order: 0 }), post("p3", { grid_order: 1 }),
      post("p4"), // posted after the last reorder
      post("p5", { pinned_at: "2026-12-01T00:00:00Z", grid_order: 9 }),
    ];
    expect(orderProfilePosts(list).map(p => p.id)).toEqual(["p5", "p4", "p2", "p3", "p1"]);
  });
  it("puts the most recently pinned post first among pinned ones", () => {
    const out = orderProfilePosts([post("p1", { pinned_at: "2026-12-01T00:00:00Z" }), post("p2", { pinned_at: "2026-12-05T00:00:00Z" })]);
    expect(out.map(p => p.id)).toEqual(["p2", "p1"]);
  });
  it("does not change the list it was given", () => {
    const list = [post("p1"), post("p2")];
    orderProfilePosts(list);
    expect(list.map(p => p.id)).toEqual(["p1", "p2"]);
  });
  it("moves one item and clamps to the ends", () => {
    expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(moveItem(["a", "b"], 0, 9)).toEqual(["b", "a"]);
    expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });
  it("finds the cell under a pointer", () => {
    const box = { left: 10, top: 100, width: 300, height: 600 };
    expect(cellFromPoint(15, 105, box, 3, 7)).toBe(0);
    expect(cellFromPoint(305, 105, box, 3, 7)).toBe(2);
    expect(cellFromPoint(15, 305, box, 3, 7)).toBe(6);
    expect(cellFromPoint(305, 305, box, 3, 7)).toBe(6); // empty slot in the last row: nearest real cell
    expect(cellFromPoint(5, 105, box, 3, 7)).toBeNull();
    expect(cellFromPoint(15, 105, box, 3, 0)).toBeNull();
    expect(cellFromPoint(Number.NaN, 105, box, 3, 7)).toBeNull();
  });
  it("applies a saved order to the loaded posts", () => {
    const out = withGridOrder([{ id: "a", grid_order: null }, { id: "b", grid_order: 4 }, { id: "z" }], ["b", "a"]);
    expect(out.map(p => p.grid_order)).toEqual([1, 0, undefined]);
  });
  it("saves through the database function and reports failure", async () => {
    rpc.mockResolvedValueOnce({ error: null });
    expect(await saveGridOrder(["a", "b"])).toBe(true);
    expect(rpc).toHaveBeenCalledWith("set_grid_order", { _ids: ["a", "b"] });
    rpc.mockResolvedValueOnce({ error: { message: "no" } });
    expect(await saveGridOrder([])).toBe(false);
  });
});

describe("ReorderGrid", () => {
  // jsdom has no PointerEvent: a mouse event with the same coordinates stands in for it.
  if (typeof window.PointerEvent === "undefined") (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = class extends MouseEvent {} as typeof MouseEvent;
  const items = ["a", "b", "c", "d"].map(id => ({ id, media_url: `https://x/${id}.jpg`, media_type: "image" }));

  it("moves a post with the arrow keys", () => {
    const onChange = vi.fn();
    render(<ReorderGrid items={items} onChange={onChange} />);
    fireEvent.keyDown(screen.getAllByRole("listitem")[0], { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith([items[1], items[0], items[2], items[3]]);
    onChange.mockClear();
    fireEvent.keyDown(screen.getAllByRole("listitem")[0], { key: "ArrowDown" });
    expect(onChange).toHaveBeenCalledWith([items[1], items[2], items[3], items[0]]);
    onChange.mockClear();
    fireEvent.keyDown(screen.getAllByRole("listitem")[0], { key: "ArrowLeft" }); // already first
    expect(onChange).not.toHaveBeenCalled();
  });

  it("moves a post when its handle is dragged over another cell", () => {
    const onChange = vi.fn();
    render(<ReorderGrid items={items} onChange={onChange} />);
    const grid = screen.getByRole("list", { name: /reorder your posts/i });
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(screen.getAllByTestId("drag-handle")[0]);
    fireEvent.pointerMove(grid, { clientX: 250, clientY: 20 }); // third column, first row
    expect(onChange).toHaveBeenLastCalledWith([items[1], items[2], items[0], items[3]]);
    fireEvent.pointerUp(grid);
    onChange.mockClear();
    fireEvent.pointerMove(grid, { clientX: 250, clientY: 20 }); // dropped: moving does nothing now
    expect(onChange).not.toHaveBeenCalled();
  });
});
