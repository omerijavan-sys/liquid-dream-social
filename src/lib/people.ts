import { supabase } from "@/integrations/supabase/client";

/**
 * Lists you keep about other people: Close friends, Restricted, Muted and Favorites.
 * Only you can read your own lists; the people on them aren't told.
 */
export type PersonList = "close_friends" | "user_restricts" | "user_mutes" | "user_favorites";
export type Person = { user_id: string; username: string | null; display_name: string | null; avatar_url: string | null };

const COLUMN: Record<PersonList, { owner: string; other: string }> = {
  close_friends: { owner: "owner_id", other: "friend_id" },
  user_restricts: { owner: "owner_id", other: "restricted_id" },
  user_mutes: { owner: "owner_id", other: "muted_id" },
  user_favorites: { owner: "owner_id", other: "favorite_id" },
};

export const LIST_LABEL: Record<PersonList, string> = {
  close_friends: "Close friends",
  user_restricts: "Restricted",
  user_mutes: "Muted",
  user_favorites: "Favorites",
};

// The list tables aren't all in the generated client types; the column names come from COLUMN above.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (t: PersonList) => supabase.from(t as any) as any;

export const listIds = async (me: string, list: PersonList): Promise<Set<string>> => {
  const c = COLUMN[list];
  const { data } = await table(list).select(c.other).eq(c.owner, me).limit(1000);
  return new Set(((data ?? []) as Record<string, string>[]).map((r) => r[c.other]));
};

export const listPeople = async (me: string, list: PersonList): Promise<Person[]> => {
  const ids = [...(await listIds(me, list))];
  if (!ids.length) return [];
  const { data } = await supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", ids);
  return data ?? [];
};

export const isOnList = async (me: string, list: PersonList, other: string): Promise<boolean> => {
  const c = COLUMN[list];
  const { data } = await table(list).select(c.other).eq(c.owner, me).eq(c.other, other).maybeSingle();
  return !!data;
};

export const setOnList = async (me: string, list: PersonList, other: string, on: boolean) => {
  const c = COLUMN[list];
  const { error } = on
    ? await table(list).upsert({ [c.owner]: me, [c.other]: other }, { onConflict: `${c.owner},${c.other}`, ignoreDuplicates: true })
    : await table(list).delete().eq(c.owner, me).eq(c.other, other);
  if (error) throw error;
};

export const searchPeople = async (query: string, limit = 20): Promise<Person[]> => {
  const q = query.trim().replace(/[%_,()]/g, "");
  if (!q) return [];
  const { data } = await supabase.from("profiles").select("user_id, username, display_name, avatar_url")
    .or(`username.ilike.%${q}%,display_name.ilike.%${q}%`).limit(limit);
  return data ?? [];
};

export const personName = (p: Pick<Person, "username" | "display_name">) => p.username || p.display_name || "Primegram member";

/** Find someone by @username (case-insensitive). */
export const findByUsername = async (username: string): Promise<string | null> => {
  const clean = username.replace(/^@/, "").replace(/[%_,()]/g, "");
  if (!clean) return null;
  const { data } = await supabase.from("profiles").select("user_id").ilike("username", clean).limit(1).maybeSingle();
  return data?.user_id ?? null;
};
