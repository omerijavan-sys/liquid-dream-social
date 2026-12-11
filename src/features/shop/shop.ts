import { supabase } from "@/integrations/supabase/client";

// Shop tables are newer than the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const shopDb = supabase.from.bind(supabase) as unknown as (t: string) => any;

export type Product = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  price_kes: number;
  image_url: string;
  link_url: string | null;
  active: boolean;
  created_at: string;
};

export const PRODUCT_COLS = "id, user_id, title, description, price_kes, image_url, link_url, active, created_at";

export const formatKes = (n: number) => `KSh ${Math.round(n).toLocaleString("en-KE")}`;

export const myProducts = async (uid: string): Promise<Product[]> => {
  const { data } = await shopDb("shop_products").select(PRODUCT_COLS).eq("user_id", uid).order("created_at", { ascending: false }).limit(100);
  return (data ?? []) as Product[];
};

export const shopOf = async (uid: string): Promise<Product[]> => {
  const { data } = await shopDb("shop_products").select(PRODUCT_COLS).eq("user_id", uid).eq("active", true).order("created_at", { ascending: false }).limit(100);
  return (data ?? []) as Product[];
};

export const productsOnPost = async (postId: string): Promise<Product[]> => {
  const { data } = await shopDb("post_products").select(`product_id, shop_products(${PRODUCT_COLS})`).eq("post_id", postId);
  return ((data ?? []) as { shop_products: Product | null }[]).map(r => r.shop_products).filter((p): p is Product => !!p && p.active);
};

/** Posts someone was invited to and accepted as a collaborator; they show on that person's profile too. */
export const collabPostsOf = async (uid: string) => {
  const { data } = await shopDb("post_collaborators").select("post_id").eq("user_id", uid).eq("status", "accepted").limit(60);
  const ids = ((data ?? []) as { post_id: string }[]).map(r => r.post_id);
  if (!ids.length) return [];
  const { data: posts } = await supabase.from("posts").select("*").in("id", ids).neq("media_type", "story");
  return ((posts ?? []) as { archived_at?: string | null }[]).filter(p => !p.archived_at);
};

/** Merges collab posts into a profile grid, newest first, keeping pinned posts on top. */
export const withCollabPosts = <T extends { id: string; created_at: string; pinned_at?: string | null }>(own: T[], collab: T[]): T[] => {
  if (!collab.length) return own;
  const seen = new Set(own.map(p => p.id));
  const pinned = own.filter(p => p.pinned_at);
  const rest = [...own.filter(p => !p.pinned_at), ...collab.filter(p => !seen.has(p.id))].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return [...pinned, ...rest];
};
