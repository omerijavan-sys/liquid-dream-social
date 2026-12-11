import { supabase } from "@/integrations/supabase/client";

/**
 * Saved posts live in the database (post_saves), so they follow you to every device.
 * One query loads all your saved ids; every post on screen reads from that shared set.
 */
export type SavedCollection = { id: string; name: string; created_at: string };

const LEGACY_KEY = "primegram:savedPosts";
let owner: string | null = null;
let ids = new Set<string>();
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Older builds kept saves on the phone only; move them to the account once. */
const migrateLegacy = async (me: string) => {
  let legacy: string[] = [];
  try { legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || "[]"); } catch { /* ignore */ }
  if (!Array.isArray(legacy) || !legacy.length) return;
  const rows = legacy.filter((id) => typeof id === "string" && !ids.has(id)).slice(0, 500).map((post_id) => ({ user_id: me, post_id }));
  if (rows.length) {
    const { error } = await supabase.from("post_saves").upsert(rows, { onConflict: "user_id,post_id", ignoreDuplicates: true });
    if (error) return; // keep the local copy and try again next time
    rows.forEach((r) => ids.add(r.post_id));
  }
  localStorage.removeItem(LEGACY_KEY);
};

export const loadSaved = (me: string | null | undefined): Promise<void> => {
  if (!me) { owner = null; ids = new Set(); emit(); return Promise.resolve(); }
  if (owner === me && loading) return loading;
  owner = me;
  loading = (async () => {
    const { data } = await supabase.from("post_saves").select("post_id").eq("user_id", me).limit(5000);
    ids = new Set((data ?? []).map((r) => r.post_id));
    await migrateLegacy(me);
    emit();
  })();
  return loading;
};

export const isSaved = (postId: string) => ids.has(postId);
export const subscribeSaved = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export const setSaved = async (me: string, postId: string, save: boolean, collectionId: string | null = null) => {
  if (save) ids.add(postId); else ids.delete(postId);
  emit();
  const { error } = save
    ? await supabase.from("post_saves").upsert({ user_id: me, post_id: postId, collection_id: collectionId }, { onConflict: "user_id,post_id" })
    : await supabase.from("post_saves").delete().eq("user_id", me).eq("post_id", postId);
  if (error) {
    if (save) ids.delete(postId); else ids.add(postId);
    emit();
    throw error;
  }
};

export const moveSaved = async (me: string, postId: string, collectionId: string | null) => {
  const { error } = await supabase.from("post_saves").update({ collection_id: collectionId }).eq("user_id", me).eq("post_id", postId);
  if (error) throw error;
};

export const listCollections = async (me: string): Promise<SavedCollection[]> => {
  const { data } = await supabase.from("saved_collections").select("id, name, created_at").eq("user_id", me).order("created_at", { ascending: true });
  return data ?? [];
};

export const createCollection = async (me: string, name: string): Promise<SavedCollection> => {
  const { data, error } = await supabase.from("saved_collections").insert({ user_id: me, name: name.trim() }).select("id, name, created_at").single();
  if (error) throw error;
  return data;
};

export const deleteCollection = async (id: string) => {
  const { error } = await supabase.from("saved_collections").delete().eq("id", id);
  if (error) throw error;
};

/** Saved post ids, newest first, optionally only one collection. */
export const listSavedPostIds = async (me: string, collectionId?: string | null): Promise<string[]> => {
  let q = supabase.from("post_saves").select("post_id").eq("user_id", me).order("created_at", { ascending: false }).limit(500);
  if (collectionId) q = q.eq("collection_id", collectionId);
  const { data } = await q;
  return (data ?? []).map((r) => r.post_id);
};
