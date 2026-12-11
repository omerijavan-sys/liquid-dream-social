import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { ExternalLink, MessageCircle, ShoppingBag, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { openLink } from "@/utils/openLink";
import { formatKes, productsOnPost, shopDb, type Product } from "@/features/shop/shop";

export type Collaborator = { user_id: string; username: string | null; display_name: string | null };

const cache = new Map<string, { collabs: Collaborator[]; products: Product[] }>();

/** A post's accepted collaborators and tagged products (fetched once per post). */
export const usePostExtras = (postId?: string) => {
  const [v, setV] = useState(() => (postId && cache.get(postId)) || { collabs: [] as Collaborator[], products: [] as Product[] });
  useEffect(() => {
    if (!postId || cache.has(postId)) return;
    let cancelled = false;
    void (async () => {
      const [{ data: rows }, products] = await Promise.all([
        shopDb("post_collaborators").select("user_id").eq("post_id", postId).eq("status", "accepted"),
        productsOnPost(postId),
      ]);
      const ids = ((rows ?? []) as { user_id: string }[]).map(r => r.user_id);
      const { data: profs } = ids.length ? await supabase.from("profiles").select("user_id, username, display_name").in("user_id", ids) : { data: [] };
      const next = { collabs: (profs ?? []) as Collaborator[], products };
      cache.set(postId, next);
      if (!cancelled) setV(next);
    })();
    return () => { cancelled = true; };
  }, [postId]);
  return v;
};

/** "and name" after the author, like Instagram's collab posts. */
export const CollabNames = ({ collabs }: { collabs: Collaborator[] }) => {
  const navigate = useNavigate();
  if (!collabs.length) return null;
  const first = collabs[0];
  return (
    <span className="truncate font-semibold text-foreground">
      <span className="font-normal text-muted-foreground"> and </span>
      {collabs.length === 1
        ? <span role="link" tabIndex={0} onClick={(e) => { e.stopPropagation(); navigate(`/profile/${first.user_id}`); }}>{first.username || first.display_name || "user"}</span>
        : `${collabs.length} others`}
    </span>
  );
};

/** Bottom sheet listing the products tagged on a post. */
export const ProductSheet = ({ products, sellerId, onClose }: { products: Product[]; sellerId?: string; onClose: () => void }) => {
  const navigate = useNavigate();
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50" onClick={onClose}>
      <div className="max-h-[75vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-background p-4 pb-8" onClick={e => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <span className="flex items-center gap-2 font-semibold text-foreground"><ShoppingBag className="h-5 w-5" />Products in this post</span>
          <button type="button" onClick={onClose} aria-label="Close products"><X className="h-5 w-5 text-foreground" /></button>
        </div>
        <div className="space-y-3">
          {products.map(p => <ProductCard key={p.id} product={p} onMessage={sellerId ? () => navigate(`/messages?to=${sellerId}`) : undefined} />)}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export const ProductCard = ({ product: p, onMessage, footer }: { product: Product; onMessage?: () => void; footer?: React.ReactNode }) => (
  <div className="flex gap-3 rounded-2xl border border-border bg-card p-3">
    <img src={p.image_url} alt={p.title} className="h-20 w-20 shrink-0 rounded-xl object-cover" />
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-semibold text-foreground">{p.title}</p>
      <p className="text-sm font-bold text-primary">{formatKes(p.price_kes)}</p>
      {p.description && <p className="line-clamp-2 text-xs text-muted-foreground">{p.description}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {p.link_url && <button type="button" onClick={() => void openLink(p.link_url!)} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"><ExternalLink className="h-3.5 w-3.5" />Buy</button>}
        {onMessage && <button type="button" onClick={onMessage} className="inline-flex items-center gap-1 rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground"><MessageCircle className="h-3.5 w-3.5" />Message seller</button>}
        {footer}
      </div>
    </div>
  </div>
);
