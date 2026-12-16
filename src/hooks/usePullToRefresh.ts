import { useEffect, useRef, useState, type RefObject } from "react";

const TRIGGER = 72; // px pulled (after resistance) that starts a refresh
const MAX = 110;

/**
 * Instagram-style pull down to refresh on the page's own scroll. Native listeners on `ref` only,
 * so swipes inside portaled overlays (story viewer, sheets) never start a refresh.
 */
export function usePullToRefresh(ref: RefObject<HTMLElement>, onRefresh: () => Promise<unknown> | void) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const cb = useRef(onRefresh);
  cb.current = onRefresh;
  const busy = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let startY = 0, startX = 0, active = false, decided = false, dist = 0;
    const blocked = () => busy.current || window.scrollY > 0 || !!document.querySelector('[aria-modal="true"]');
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1 || blocked()) { active = false; return; }
      startY = e.touches[0].clientY; startX = e.touches[0].clientX; active = true; decided = false; dist = 0;
    };
    const move = (e: TouchEvent) => {
      if (!active) return;
      const dy = e.touches[0].clientY - startY, dx = e.touches[0].clientX - startX;
      if (!decided) {
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
        decided = true;
        // sideways (story row) or upward swipes are ordinary scrolling
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || window.scrollY > 0) { active = false; return; }
      }
      dist = Math.min(MAX, Math.max(0, dy) * 0.5);
      if (dist > 0 && e.cancelable) e.preventDefault();
      setPull(dist);
    };
    const end = () => {
      if (!active) return;
      active = false;
      if (dist < TRIGGER) { setPull(0); return; }
      busy.current = true; setRefreshing(true); setPull(TRIGGER * 0.75);
      const minSpin = new Promise((r) => setTimeout(r, 650));
      Promise.all([Promise.resolve().then(() => cb.current()).catch(() => undefined), minSpin]).finally(() => {
        busy.current = false; setRefreshing(false); setPull(0);
      });
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [ref]);

  return { pull, refreshing, ready: pull >= TRIGGER };
}
