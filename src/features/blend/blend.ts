import { supabase } from "@/integrations/supabase/client";

export type BlendRow = { id: string; user_a: string; user_b: string; invited_by: string; status: "pending" | "active"; created_at: string };
export type BlendStatus = "none" | "sent" | "incoming" | "active";
export type BlendReel = {
  id: string; user_id: string; video_url: string; thumbnail_url: string | null; caption: string | null; likes_count: number; created_at: string;
  both_like: boolean; profile: { display_name: string | null; avatar_url: string | null; username: string | null } | null;
};

export const PAGE_SIZE = 20;

export const otherMember = (b: Pick<BlendRow, "user_a" | "user_b">, me: string): string => (b.user_a === me ? b.user_b : b.user_a);

/** Where a pair stands, from my point of view. */
export const blendStatus = (b: BlendRow | null | undefined, me: string): BlendStatus => {
  if (!b) return "none";
  if (b.status === "active") return "active";
  return b.invited_by === me ? "sent" : "incoming";
};

export const blendLabel = (s: BlendStatus): string =>
  s === "none" ? "Start a Blend" : s === "sent" ? "Blend invite sent" : s === "incoming" ? "Answer Blend invite" : "Open Blend";

/** Adds a page of reels, never showing the same reel twice. */
export const appendUnique = (have: BlendReel[], more: BlendReel[]): BlendReel[] => {
  const seen = new Set(have.map(r => r.id));
  return [...have, ...more.filter(r => !seen.has(r.id))];
};

export const blendError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "";
  return m || "Something went wrong. Try again.";
};

export const pairFilter = (me: string, other: string): string => {
  const [a, b] = me < other ? [me, other] : [other, me];
  return `and(user_a.eq.${a},user_b.eq.${b})`;
};

export const getBlendWith = async (me: string, other: string): Promise<BlendRow | null> => {
  const { data } = await supabase.from("blends").select("*").or(pairFilter(me, other)).maybeSingle();
  return (data as BlendRow | null) ?? null;
};

export const listBlends = async (): Promise<BlendRow[]> => {
  const { data, error } = await supabase.from("blends").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as BlendRow[];
};

export const inviteBlend = async (user: string): Promise<string> => {
  const { data, error } = await supabase.rpc("invite_blend", { _user: user });
  if (error) throw error;
  return data as string;
};
export const answerBlend = async (id: string, accept: boolean): Promise<void> => {
  const { error } = await supabase.rpc("answer_blend", { _id: id, _accept: accept });
  if (error) throw error;
};
export const leaveBlend = async (id: string): Promise<void> => {
  const { error } = await supabase.rpc("leave_blend", { _id: id });
  if (error) throw error;
};

export const fetchBlendFeed = async (id: string, offset: number): Promise<BlendReel[]> => {
  const { data, error } = await supabase.rpc("blend_feed", { _id: id, _limit: PAGE_SIZE, _offset: offset });
  if (error) throw error;
  const rows = data ?? [];
  const ids = [...new Set(rows.map(r => r.user_id))];
  const { data: ps } = ids.length ? await supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", ids) : { data: [] };
  const pm = new Map((ps ?? []).map(p => [p.user_id, p]));
  return rows.map(r => ({ ...r, profile: pm.get(r.user_id) ?? null }));
};

export const profileNames = async (ids: string[]): Promise<Map<string, { username: string | null; display_name: string | null; avatar_url: string | null }>> => {
  if (!ids.length) return new Map();
  const { data } = await supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", ids);
  return new Map((data ?? []).map(p => [p.user_id, p]));
};
