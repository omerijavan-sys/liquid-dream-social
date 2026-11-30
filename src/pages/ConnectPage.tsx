/** primegramx.co.ke/connect: allow Prime Store to sign in with this account, or see and disconnect connected apps. */
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Check, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { table } from "@/features/shared/ui";
import { approveStore, connectedApps, disconnectApp, readStoreRequest, returnAddress, type StoreRequest } from "@/features/connect/storeSignIn";

const APP_NAMES: Record<string, string> = { "prime-store": "Prime Store" };

const Shell = ({ children }: { children: React.ReactNode }) => (
  <main className="min-h-screen bg-background flex items-center justify-center p-5">
    <div className="w-full max-w-md liquid-glass rounded-3xl p-6 space-y-4 relative z-10">{children}</div>
  </main>
);

const primary = "depth-press flex-1 rounded-2xl bg-primary px-4 py-3 text-center text-sm font-semibold text-primary-foreground disabled:opacity-50";
const quiet = "depth-press flex-1 rounded-2xl liquid-glass-subtle px-4 py-3 text-center text-sm font-semibold text-foreground disabled:opacity-50";

interface Me { display_name: string | null; username: string | null; avatar_url: string | null; is_verified: boolean | null }

export const Allow = ({ request, userId, go = (url: string) => window.location.assign(url), approve = approveStore }:
  { request: StoreRequest; userId: string; go?: (url: string) => void; approve?: typeof approveStore }) => {
  const [back, setBack] = useState<string | null>(null);
  const me = useQuery({
    queryKey: ["connect", "me", userId],
    queryFn: async () => (await table("profiles").select("display_name, username, avatar_url, is_verified").eq("user_id", userId).maybeSingle()).data as Me | null,
  });
  const allow = useMutation({
    mutationFn: () => approve(request.challenge),
    onSuccess: (code) => {
      const url = returnAddress(request, { code });
      setBack(url);
      go(url);
    },
  });
  const name = me.data?.display_name || me.data?.username || "Your account";
  const here = window.location.pathname + window.location.search;

  if (back) {
    return (
      <Shell>
        <h1 className="text-xl text-display text-foreground">You're signed in</h1>
        <p className="text-sm text-muted-foreground">Taking you back to Prime Store. If nothing happens, use the button.</p>
        {/* a tap always works, even when the browser will not switch apps on its own */}
        <a href={back} className={`${primary} block`}>Return to Prime Store</a>
      </Shell>
    );
  }
  return (
    <Shell>
      <h1 className="text-xl text-display text-foreground">Sign in to Prime Store with Primegram</h1>
      <div className="flex items-center gap-3 rounded-2xl liquid-glass-subtle p-3 relative z-10">
        {me.data?.avatar_url
          ? <img src={me.data.avatar_url} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
          : <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary/15 font-bold">{name.slice(0, 1).toUpperCase()}</span>}
        <div className="min-w-0">
          <p className="flex items-center gap-1 truncate font-semibold text-foreground">{name}{me.data?.is_verified && <BadgeCheck aria-label="Verified" className="h-4 w-4 shrink-0 text-primary" />}</p>
          {me.data?.username && <p className="truncate text-xs text-muted-foreground">@{me.data.username}</p>}
        </div>
      </div>
      <ul className="space-y-2 text-sm">
        <li className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>Prime Store sees your name, username, photo and verified tick.</span></li>
        <li className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>It can save a developer registration, if you choose to make one.</span></li>
        <li className="flex gap-2"><X aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" /><span>It never gets your password, email, phone number, messages or wallet, and it cannot post.</span></li>
      </ul>
      {allow.error && <p role="alert" className="text-sm text-destructive">{allow.error.message}</p>}
      <div className="flex gap-2">
        <button className={quiet} disabled={allow.isPending} onClick={() => go(returnAddress(request, { error: "cancelled" }))}>Cancel</button>
        <button className={primary} disabled={allow.isPending || me.isLoading} onClick={() => allow.mutate()}>{allow.isPending ? "Signing in…" : "Allow"}</button>
      </div>
      <p className="text-center text-xs text-muted-foreground">
        Stays signed in for 30 days. <Link className="underline underline-offset-4" to={`/auth?addAccount=1&next=${encodeURIComponent(here)}`}>Use another account</Link>
      </p>
    </Shell>
  );
};

export const MyApps = ({ load = connectedApps, remove = disconnectApp }: { load?: typeof connectedApps; remove?: typeof disconnectApp }) => {
  const client = useQueryClient();
  const apps = useQuery({ queryKey: ["connect", "apps"], queryFn: load, retry: false });
  const drop = useMutation({ mutationFn: remove, onSettled: () => client.invalidateQueries({ queryKey: ["connect", "apps"] }) });
  return (
    <Shell>
      <h1 className="text-xl text-display text-foreground">Apps signed in with Primegram</h1>
      {apps.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {(apps.error || drop.error) && <p role="alert" className="text-sm text-destructive">{(apps.error || drop.error)?.message}</p>}
      {apps.data?.length === 0 && <p className="text-sm text-muted-foreground">No app is signed in with your account.</p>}
      <ul className="space-y-2">
        {apps.data?.map((a) => (
          <li key={a.app} className="flex items-center justify-between gap-3 rounded-2xl liquid-glass-subtle p-3 relative z-10">
            <div className="min-w-0">
              <p className="font-semibold text-foreground">{APP_NAMES[a.app] ?? a.app}</p>
              <p className="text-xs text-muted-foreground">{a.devices === 1 ? "1 device" : `${a.devices} devices`}, last used {new Date(a.last_used_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</p>
            </div>
            <button className="depth-press shrink-0 rounded-xl border border-border px-3 py-2 text-xs font-semibold" disabled={drop.isPending} onClick={() => drop.mutate(a.app)}>Disconnect</button>
          </li>
        ))}
      </ul>
      <Link to="/" className={`${quiet} block`}>Back to Primegram</Link>
    </Shell>
  );
};

const ConnectPage = () => {
  const [query] = useSearchParams();
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  // guests and anonymous sessions have no account to share
  const account = user && !user.is_anonymous ? user : null;

  useEffect(() => {
    if (loading || account) return;
    navigate(`/auth?next=${encodeURIComponent(window.location.pathname + window.location.search)}`, { replace: true });
  }, [loading, account, navigate]);

  if (loading || !account) return <Shell><p className="text-sm text-muted-foreground">Opening Primegram sign in…</p></Shell>;
  if (![...query.keys()].length) return <MyApps />;
  const request = readStoreRequest(query);
  if (!request) {
    return (
      <Shell>
        <h1 className="text-xl text-display text-foreground">This sign-in link is not complete</h1>
        <p className="text-sm text-muted-foreground">Open Prime Store and press "Continue with Primegram" again.</p>
        <Link to="/" className={`${quiet} block`}>Back to Primegram</Link>
      </Shell>
    );
  }
  return <Allow request={request} userId={account.id} />;
};

export default ConnectPage;
