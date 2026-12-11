import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ImagePlus, Loader2, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { mediaStorage } from "@/lib/mediaStorage";
import { UPLOAD_CACHE } from "@/utils/media";
import { myProducts, shopDb, shopOf, type Product } from "@/features/shop/shop";
import { ProductCard } from "@/features/shop/PostExtras";

/** A profile's Shop: the owner adds and manages products; visitors buy through the seller's link or a message. */
const ShopTab = ({ userId, isOwner }: { userId: string; isOwner: boolean }) => {
  const navigate = useNavigate();
  const [items, setItems] = useState<Product[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ title: "", price: "", description: "", link: "" });
  const [image, setImage] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => setItems(await (isOwner ? myProducts(userId) : shopOf(userId))), [userId, isOwner]);
  useEffect(() => { setItems(null); void load(); }, [load]);

  const save = async () => {
    const title = form.title.trim();
    const price = Math.round(Number(form.price));
    const link = form.link.trim();
    if (!title) { toast.error("Give your product a name"); return; }
    if (!Number.isFinite(price) || price < 1 || price > 10_000_000) { toast.error("Enter a price in KSh"); return; }
    if (link && !/^https:\/\/\S{3,}$/.test(link)) { toast.error("The link must start with https://"); return; }
    if (!image) { toast.error("Add a photo of the product"); return; }
    setSaving(true);
    try {
      const path = `${userId}/product_${Date.now()}.${image.name.split(".").pop() || "jpg"}`;
      const { error: upErr } = await mediaStorage.upload(path, image, { cacheControl: UPLOAD_CACHE });
      if (upErr) throw upErr;
      const image_url = mediaStorage.getPublicUrl(path).data.publicUrl;
      const { error } = await shopDb("shop_products").insert({ title, price_kes: price, description: form.description.trim() || null, link_url: link || null, image_url });
      if (error) throw error;
      toast.success("Product added to your shop");
      setForm({ title: "", price: "", description: "", link: "" }); setImage(null); setAdding(false);
      void load();
    } catch (e) {
      toast.error((e as Error).message || "Couldn't add the product");
    } finally { setSaving(false); }
  };

  const toggle = async (p: Product) => {
    const { error } = await shopDb("shop_products").update({ active: !p.active }).eq("id", p.id);
    if (error) toast.error("Couldn't update the product"); else void load();
  };
  const remove = async (p: Product) => {
    if (!window.confirm(`Delete "${p.title}"?`)) return;
    const { error } = await shopDb("shop_products").delete().eq("id", p.id);
    if (error) toast.error("Couldn't delete the product"); else void load();
  };

  const input = "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary";
  return (
    <div className="space-y-3 p-3">
      {isOwner && (adding ? (
        <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => setImage(e.target.files?.[0] ?? null)} />
          <button type="button" onClick={() => fileRef.current?.click()} className="flex h-32 w-full items-center justify-center overflow-hidden rounded-xl bg-secondary text-sm text-muted-foreground">
            {image ? <img src={URL.createObjectURL(image)} alt="" className="h-full w-full object-cover" /> : <span className="flex items-center gap-2"><ImagePlus className="h-5 w-5" />Add a product photo</span>}
          </button>
          <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value.slice(0, 80) }))} placeholder="Product name" aria-label="Product name" className={input} />
          <input value={form.price} onChange={e => setForm(f => ({ ...f, price: e.target.value.replace(/[^\d]/g, "").slice(0, 8) }))} placeholder="Price (KSh)" inputMode="numeric" aria-label="Price in KSh" className={input} />
          <textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value.slice(0, 500) }))} rows={2} placeholder="Description (optional)" aria-label="Description" className={`${input} resize-none`} />
          <input value={form.link} onChange={e => setForm(f => ({ ...f, link: e.target.value.slice(0, 500) }))} placeholder="Where to buy: https://… (optional)" inputMode="url" aria-label="Buy link" className={input} />
          <p className="text-xs text-muted-foreground">Without a link, buyers message you to order.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setAdding(false)} className="flex-1 rounded-xl bg-secondary py-2 text-sm font-semibold text-foreground">Cancel</button>
            <button type="button" disabled={saving} onClick={() => void save()} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">{saving && <Loader2 className="h-4 w-4 animate-spin" />}Add product</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-border py-3 text-sm font-semibold text-foreground"><Plus className="h-4 w-4" />Add a product</button>
      ))}
      {items === null ? <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        : items.length === 0 ? (
          <div className="flex flex-col items-center py-14 text-center text-sm text-muted-foreground">
            <ShoppingBag className="mb-3 h-10 w-10" />
            {isOwner ? "Add products, then tag them in your posts so people can shop them." : "No products yet."}
          </div>
        ) : items.map(p => (
          <div key={p.id} className={p.active ? "" : "opacity-60"}>
            <ProductCard product={p} onMessage={isOwner ? undefined : () => navigate(`/messages?to=${userId}`)} footer={isOwner && (
              <>
                <button type="button" onClick={() => void toggle(p)} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground">{p.active ? "Hide" : "Show"}</button>
                <button type="button" onClick={() => void remove(p)} aria-label={`Delete ${p.title}`} className="rounded-lg bg-secondary px-2 py-1.5 text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
              </>
            )} />
          </div>
        ))}
    </div>
  );
};

export default ShopTab;
