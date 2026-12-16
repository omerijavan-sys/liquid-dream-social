import { useEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import VideoThumb from "@/components/VideoThumb";
import { cellFromPoint, moveItem } from "./gridOrder";

export type ReorderItem = { id: string; media_url?: string | null; media_type?: string | null; thumbnail_url?: string | null };

const COLS = 3;

/**
 * The profile grid in "reorder" mode. Grab a post by its handle and drag it to a new place (works with a finger or a mouse),
 * or focus a post and use the arrow keys. Only the handle captures touches, so you can still scroll the page.
 */
const ReorderGrid = ({ items, onChange }: { items: ReorderItem[]; onChange: (items: ReorderItem[]) => void }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");

  const move = (id: string, to: number) => {
    const from = items.findIndex(i => i.id === id);
    if (from < 0) return;
    const target = Math.max(0, Math.min(items.length - 1, to));
    if (target === from) return;
    onChange(moveItem(items, from, target));
    setAnnounce(`Moved to position ${target + 1} of ${items.length}`);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragId || !boxRef.current) return;
    const to = cellFromPoint(e.clientX, e.clientY, boxRef.current.getBoundingClientRect(), COLS, items.length);
    if (to !== null) move(dragId, to);
  };
  const end = () => setDragId(null);
  // The finger can lift outside the grid; always finish the drag.
  useEffect(() => {
    if (!dragId) return;
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => { window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end); };
  }, [dragId]);

  const key = (e: React.KeyboardEvent, id: string, i: number) => {
    const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" ? -COLS : e.key === "ArrowDown" ? COLS : 0;
    if (!step) return;
    e.preventDefault();
    move(id, i + step);
    requestAnimationFrame(() => boxRef.current?.querySelector<HTMLElement>(`[data-id="${id}"]`)?.focus());
  };

  return (
    <div ref={boxRef} className="prime-profile-grid grid grid-cols-3 gap-0.5 p-0.5" role="list" aria-label="Reorder your posts" onPointerMove={onPointerMove} onPointerUp={end} onPointerCancel={end}>
      {items.map((item, i) => (
        <div key={item.id} role="listitem" data-id={item.id} tabIndex={0} aria-label={`Post ${i + 1} of ${items.length}. Use the arrow keys to move it.`} onKeyDown={e => key(e, item.id, i)}
          className={`relative aspect-square overflow-hidden bg-black/30 outline-none focus-visible:ring-2 focus-visible:ring-amber-200 ${dragId === item.id ? "z-10 scale-95 opacity-80 ring-2 ring-amber-200" : ""}`}>
          {item.media_url && (item.media_type === "video"
            ? <VideoThumb src={item.media_url} poster={item.thumbnail_url} />
            : <img src={item.media_url} alt="" className="h-full w-full object-cover" draggable={false} />)}
          <button type="button" aria-label={`Drag post ${i + 1}`} data-testid="drag-handle"
            onPointerDown={e => { e.preventDefault(); e.currentTarget.releasePointerCapture?.(e.pointerId); setDragId(item.id); }}
            className="absolute left-1 top-1 flex h-9 w-9 touch-none items-center justify-center rounded-full bg-black/60 text-white">
            <GripVertical className="h-4 w-4" />
          </button>
        </div>
      ))}
      <span className="sr-only" aria-live="polite">{announce}</span>
    </div>
  );
};

export default ReorderGrid;
