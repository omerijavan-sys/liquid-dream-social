import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, renderHook } from "@testing-library/react";
import { useRef } from "react";
import { runInBackground, useUploadJobs } from "@/utils/backgroundUpload";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn(), loading: vi.fn(), dismiss: vi.fn() } }));

afterEach(() => { vi.useRealTimers(); });

describe("background upload bar", () => {
  it("drives the bar from the percentage in each step", async () => {
    vi.useFakeTimers();
    let step: (m: string) => void = () => {};
    let finish: () => void = () => {};
    const { result } = renderHook(() => useUploadJobs());
    act(() => { runInBackground("Uploading your video", (p) => { step = p; return new Promise<void>((r) => { finish = r; }); }); });
    act(() => step("Optimizing video… 45%"));
    expect(result.current[0]).toMatchObject({ message: "Optimizing video…", pct: 45 });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(result.current[0].pct).toBe(45); // real progress isn't nudged by the easing timer
    act(() => step("Uploading video… 80%"));
    expect(result.current[0]).toMatchObject({ message: "Uploading video…", pct: 80 });
    await act(async () => { finish(); await Promise.resolve(); await Promise.resolve(); });
    expect(result.current[0]).toMatchObject({ status: "done", pct: 100 });
  });
});

function touch(el: Element, type: string, y: number, x = 100) {
  const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & { touches: { clientX: number; clientY: number }[] };
  Object.defineProperty(ev, "touches", { value: type === "touchend" ? [] : [{ clientX: x, clientY: y }] });
  el.dispatchEvent(ev);
}

function Feed({ onRefresh }: { onRefresh: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const { pull, refreshing } = usePullToRefresh(ref, onRefresh);
  return <main ref={ref} data-testid="feed" data-pull={pull} data-refreshing={String(refreshing)} />;
}

describe("pull to refresh", () => {
  it("refreshes after a long enough downward pull at the top", () => {
    const onRefresh = vi.fn();
    const { getByTestId } = render(<Feed onRefresh={onRefresh} />);
    const el = getByTestId("feed");
    act(() => { touch(el, "touchstart", 100); touch(el, "touchmove", 140); touch(el, "touchmove", 300); });
    expect(Number(el.dataset.pull)).toBeGreaterThan(70);
    act(() => { touch(el, "touchend", 300); });
    expect(el.dataset.refreshing).toBe("true");
    return new Promise<void>((r) => setTimeout(() => { expect(onRefresh).toHaveBeenCalledTimes(1); r(); }, 0));
  });

  it("ignores short pulls and sideways swipes", () => {
    const onRefresh = vi.fn();
    const { getByTestId } = render(<Feed onRefresh={onRefresh} />);
    const el = getByTestId("feed");
    act(() => { touch(el, "touchstart", 100); touch(el, "touchmove", 140); touch(el, "touchend", 140); });
    act(() => { touch(el, "touchstart", 100, 100); touch(el, "touchmove", 130, 250); touch(el, "touchmove", 300, 260); touch(el, "touchend", 300); });
    expect(onRefresh).not.toHaveBeenCalled();
  });
});
