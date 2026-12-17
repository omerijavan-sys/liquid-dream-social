import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { rpc, table } from "../shared/ui";

export type Flags = Record<string, boolean>;
export type Flag = { key: string; description: string; enabled: boolean; rollout: number; updated_at: string };

/** A flag's state for this person. A flag nobody has defined (or flags that couldn't be loaded) counts as on, so a failed load never hides a feature. */
export const isOn = (flags: Flags | null, key: string, fallback = true): boolean => (flags && key in flags ? flags[key] === true : fallback);

let cache: Flags | null = null;
let loadedFor: string | null = null;
const listeners = new Set<() => void>();

export const refreshFlags = async (userId: string | null): Promise<void> => {
  const { data, error } = await rpc<Flags>("my_flags");
  if (error || !data) return;
  cache = data; loadedFor = userId ?? "";
  listeners.forEach(f => f());
};
/** For tests. */
export const resetFlags = () => { cache = null; loadedFor = null; };

export const useFlag = (key: string, fallback = true): boolean => {
  const { user } = useAuth();
  const [, tick] = useState(0);
  const uid = user?.id ?? null;
  useEffect(() => {
    const f = () => tick(n => n + 1);
    listeners.add(f);
    if (loadedFor !== (uid ?? "")) void refreshFlags(uid);
    return () => { listeners.delete(f); };
  }, [uid]);
  return isOn(cache, key, fallback);
};

export const flagError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : (e as { message?: string } | null)?.message ?? "";
  return m && m.length < 160 ? m : "Something went wrong. Try again.";
};

export const loadFlags = async (): Promise<Flag[]> => {
  const { data, error } = await table("feature_flags").select("key, description, enabled, rollout, updated_at").order("key");
  if (error) throw new Error(error.message);
  return (data ?? []) as Flag[];
};
export const saveFlag = async (key: string, enabled: boolean, rollout: number, description = ""): Promise<void> => {
  const { error } = await rpc("set_flag", { _key: key, _enabled: enabled, _rollout: Math.min(Math.max(Math.round(rollout), 0), 100), _description: description });
  if (error) throw new Error(error.message);
};
export const removeFlag = async (key: string): Promise<void> => {
  const { error } = await rpc("delete_flag", { _key: key });
  if (error) throw new Error(error.message);
};

export type Usage = { name: string; events: number; users: number; last_at: string };
export const loadUsage = async (days: number): Promise<Usage[]> => {
  const { data, error } = await rpc<Usage[]>("feature_usage", { _days: days });
  if (error) throw new Error(error.message);
  return (data ?? []).map(r => ({ ...r, events: Number(r.events), users: Number(r.users) }));
};

export type Effect = { on_active: number; on_did: number; off_active: number; off_did: number };
export const loadEffect = async (flag: string, event: string, days: number): Promise<Effect> => {
  const { data, error } = await rpc<Effect>("flag_effect", { _flag: flag, _event: event, _days: days });
  if (error) throw new Error(error.message);
  return data ?? { on_active: 0, on_did: 0, off_active: 0, off_did: 0 };
};

export const rate = (did: number, active: number): number | null => (active > 0 ? did / active : null);
export const pct = (v: number | null): string => (v === null ? "n/a" : `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`);
/** Too few people on either side makes a comparison meaningless. */
export const enoughToCompare = (e: Effect, min = 30): boolean => e.on_active >= min && e.off_active >= min;
