import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { boomerangOrder, boomerangPlayback, cellCount, layoutCells, LAYOUT_TEMPLATES, STORY_H, STORY_W } from "@/features/stories/storyCamera";
import StoryCamera from "@/features/stories/StoryCamera";

describe("boomerang frame order", () => {
  it("goes forward then back without repeating either end", () => {
    expect(boomerangOrder(5)).toEqual([0, 1, 2, 3, 4, 3, 2, 1]);
    expect(boomerangOrder(3)).toEqual([0, 1, 2, 1]);
    expect(boomerangOrder(2)).toEqual([0, 1]);
    expect(boomerangOrder(1)).toEqual([0]);
    expect(boomerangOrder(0)).toEqual([]);
  });
  it("loops cleanly: the last frame leads straight back into the first", () => {
    const order = boomerangOrder(6);
    expect(order[order.length - 1]).toBe(1); // next in the loop is 0
    expect(boomerangPlayback(6, 3)).toHaveLength(order.length * 3);
  });
});

describe("layout cells", () => {
  it.each(LAYOUT_TEMPLATES)("$id has $cells cells that fit inside the picture and don't overlap", (t) => {
    const cells = layoutCells(t.id);
    expect(cells).toHaveLength(t.cells);
    expect(cellCount(t.id)).toBe(t.cells);
    for (const c of cells) {
      expect(c.x).toBeGreaterThanOrEqual(0); expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + c.w).toBeLessThanOrEqual(STORY_W + 0.001); expect(c.y + c.h).toBeLessThanOrEqual(STORY_H + 0.001);
    }
    for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) {
      const a = cells[i], b = cells[j];
      expect(a.x + a.w <= b.x + 0.001 || b.x + b.w <= a.x + 0.001 || a.y + a.h <= b.y + 0.001 || b.y + b.h <= a.y + 0.001).toBe(true);
    }
  });
  it("lays 2 side by side across and 4 as a 2 by 2 grid", () => {
    const [l, r] = layoutCells("two-across");
    expect(l.y).toBe(r.y); expect(r.x).toBeGreaterThan(l.x);
    const four = layoutCells("four");
    expect(new Set(four.map(c => c.x)).size).toBe(2);
    expect(new Set(four.map(c => c.y)).size).toBe(2);
  });
});

describe("StoryCamera", () => {
  const stream = () => ({ getTracks: () => [{ stop: vi.fn() }] });
  beforeEach(() => { HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined); });

  it("asks for camera access plainly when it's refused", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error("no"), { name: "NotAllowedError" })) } });
    render(<StoryCamera mode="boomerang" onClose={vi.fn()} onDone={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/allow camera/i);
    expect(screen.getByRole("button", { name: /capture boomerang/i }).hasAttribute("disabled")).toBe(true);
  });

  it("layout: switching the template clears the photos and tells you which one is next", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue(stream()) } });
    render(<StoryCamera mode="layout" onClose={vi.fn()} onDone={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: /take photo/i }).hasAttribute("disabled")).toBe(false));
    expect(screen.getByText(/take photo 1 of 2/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "3 stacked" }));
    expect(screen.getByText(/take photo 1 of 3/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /use layout/i }).hasAttribute("disabled")).toBe(true);
  });
});
