import { supabase } from "@/integrations/supabase/client";

type Orderable = { id: string; created_at?: string | null; pinned_at?: string | null; grid_order?: number | null };

const time = (v?: string | null) => (v ? Date.parse(v) || 0 : 0);

/**
 * The order of a profile grid: pinned posts first (most recently pinned first), then posts added since the
 * owner last reordered (newest first), then the owner's own order. With no custom order it's just newest first.
 */
export const orderProfilePosts = <T extends Orderable>(posts: T[]): T[] =>
  [...posts].sort((a, b) => {
    const pa = !!a.pinned_at, pb = !!b.pinned_at;
    if (pa !== pb) return pa ? -1 : 1;
    if (pa && pb) return time(b.pinned_at) - time(a.pinned_at);
    const ga = a.grid_order ?? null, gb = b.grid_order ?? null;
    if (ga === null && gb !== null) return -1;
    if (ga !== null && gb === null) return 1;
    if (ga !== null && gb !== null && ga !== gb) return ga - gb;
    return time(b.created_at) - time(a.created_at);
  });

/** A copy of the list with the item at `from` moved to `to`. */
export const moveItem = <T,>(list: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || from >= list.length) return list;
  const target = Math.max(0, Math.min(list.length - 1, to));
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);
  return next;
};

/** Which grid cell a pointer is over (null when it's outside the grid). Cells are square. */
export const cellFromPoint = (x: number, y: number, box: { left: number; top: number; width: number; height: number }, cols: number, count: number): number | null => {
  if (count <= 0 || cols <= 0 || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const cell = box.width / cols;
  const col = Math.floor((x - box.left) / cell);
  const row = Math.floor((y - box.top) / cell);
  if (col < 0 || col >= cols || row < 0) return null;
  const i = row * cols + col;
  return i < count ? i : count - 1;
};

/** Give the posts their new positions (what the database will hold once the order is saved). */
export const withGridOrder = <T extends { id: string; grid_order?: number | null }>(posts: T[], orderedIds: string[]): T[] => {
  const pos = new Map(orderedIds.map((id, i) => [id, i] as const));
  return posts.map(p => (pos.has(p.id) ? { ...p, grid_order: pos.get(p.id)! } : p));
};

/** Save the owner's order (an empty list goes back to newest first). */
export const saveGridOrder = async (orderedIds: string[]): Promise<boolean> => {
  const { error } = await supabase.rpc("set_grid_order", { _ids: orderedIds });
  return !error;
};
