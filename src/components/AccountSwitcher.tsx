import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

type Face = { user_id: string; username: string | null; display_name: string | null; avatar_url: string | null };

/** Instagram-style account switcher: tap your username on your profile, pick an account saved on this device, or add one. */
const AccountSwitcher = ({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) => {
  const { user, savedAccounts, switchAccount, saveCurrentAccount } = useAuth();
  const navigate = useNavigate();
  const [faces, setFaces] = useState<Record<string, Face>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const ids = [...new Set([...(user ? [user.id] : []), ...savedAccounts.map((a) => a.userId)])];

  useEffect(() => {
    if (!open || !ids.length) return;
    void supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", ids).then(({ data }) => {
      setFaces(Object.fromEntries(((data ?? []) as Face[]).map((f) => [f.user_id, f])));
    });
  }, [open, ids.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (id: string) => {
    if (id === user?.id) { onOpenChange(false); return; }
    setBusy(id);
    try {
      await switchAccount(id);
      // Start the app fresh as the other account (feeds, chats and presence all belong to it).
      window.location.assign("/profile");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't switch. Sign in to that account again.");
      setBusy(null);
    }
  };

  const add = async () => {
    try { await saveCurrentAccount(); onOpenChange(false); navigate("/auth?addAccount=1&next=%2Fprofile"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't add an account"); }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl pb-[max(1rem,env(safe-area-inset-bottom))]">
        <SheetHeader><SheetTitle>Switch account</SheetTitle></SheetHeader>
        <div className="mt-3 space-y-1">
          {ids.map((id) => {
            const f = faces[id];
            const label = f?.username || f?.display_name || savedAccounts.find((a) => a.userId === id)?.label || "Account";
            return (
              <button key={id} type="button" onClick={() => void pick(id)} disabled={!!busy} className="flex w-full items-center gap-3 rounded-2xl p-2 text-left hover:bg-secondary/60 disabled:opacity-60">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-lg font-bold">
                  {f?.avatar_url ? <img src={f.avatar_url} alt="" className="h-full w-full object-cover" /> : label[0]?.toUpperCase()}
                </span>
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-foreground">{label}</span>{f?.display_name && f.username && <span className="block truncate text-xs text-muted-foreground">{f.display_name}</span>}</span>
                {busy === id ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : id === user?.id ? <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="h-4 w-4" /></span> : <span className="h-6 w-6 rounded-full border-2 border-border" />}
              </button>
            );
          })}
          {savedAccounts.length < 10 && (
            <button type="button" onClick={() => void add()} className="flex w-full items-center gap-3 rounded-2xl p-2 text-left hover:bg-secondary/60">
              <span className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-dashed border-border"><Plus className="h-5 w-5" /></span>
              <span className="font-semibold text-foreground">Add account</span>
            </button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default AccountSwitcher;
