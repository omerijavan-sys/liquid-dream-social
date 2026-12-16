import { supabase } from "@/integrations/supabase/client";

export type Memory = {
  id: string;
  kind: "post" | "story" | "reel";
  media_url: string;
  thumbnail_url: string | null;
  caption: string | null;
  created_at: string;
  years_ago: number;
};

export const MEMORIES_HIDDEN_KEY = "primegram-memories-hidden";

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Arguments for the database: today's month and day, plus 29 February when it's 28 February in a year without one. */
export const memoryArgs = (now = new Date()) => {
  const _month = now.getMonth() + 1, _day = now.getDate(), _year = now.getFullYear();
  const withLeap = _month === 2 && _day === 28 && !isLeap(_year);
  return { _month, _day, _year, ...(withLeap ? { _also_month: 2, _also_day: 29 } : {}) };
};

export const yearsAgoLabel = (n: number): string => (n === 1 ? "1 year ago" : `${n} years ago`);

/** Today's date as the app's own calendar day (not UTC), e.g. "2026-12-16". */
export const dayKey = (now = new Date()): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

export const isHiddenToday = (now = new Date()): boolean => {
  try { return localStorage.getItem(MEMORIES_HIDDEN_KEY) === dayKey(now); } catch { return false; }
};
export const hideMemoriesToday = (now = new Date()) => { try { localStorage.setItem(MEMORIES_HIDDEN_KEY, dayKey(now)); } catch { /* storage unavailable */ } };

/** Only well-formed rows from the database reach the screen. */
export const cleanMemories = (rows: unknown): Memory[] => {
  if (!Array.isArray(rows)) return [];
  return rows.filter((r): r is Memory => !!r && typeof r.id === "string" && typeof r.media_url === "string" && r.media_url !== "" && typeof r.years_ago === "number" && r.years_ago >= 1 && ["post", "story", "reel"].includes(r.kind));
};

export const fetchMemories = async (now = new Date()): Promise<Memory[]> => {
  const { data, error } = await supabase.rpc("memories_on_this_day", memoryArgs(now));
  return error ? [] : cleanMemories(data);
};

/** Memories grouped by how many years ago, nearest year first. */
export const groupByYears = (items: Memory[]): { years: number; items: Memory[] }[] => {
  const by = new Map<number, Memory[]>();
  for (const m of items) by.set(m.years_ago, [...(by.get(m.years_ago) ?? []), m]);
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([years, list]) => ({ years, items: list }));
};
