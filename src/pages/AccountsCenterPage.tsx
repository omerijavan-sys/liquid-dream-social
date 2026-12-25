import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Copy, Link2, ShieldCheck, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  APP_LABEL, makeLinkCode, peekLinkCode, redeemLinkCode, unlinkCenterAccount, useAccountsCenter,
  type AppKey, type CenterAccount,
} from "@/lib/accountsCenter";

const APPS: AppKey[] = ["primegram", "xora", "pixel", "nuron"];

function AccountCard({ account, onUnlink }: { account: Pick<CenterAccount, "apps" | "email_hint"> & Partial<CenterAccount>; onUnlink?: () => void }) {
  const first = APPS.map((a) => account.apps[a]).find(Boolean);
  return (
    <div className="liquid-glass rounded-2xl p-4 space-y-3">
      <div className="flex items-center gap-3">
        {first?.avatar
          ? <img src={first.avatar} alt="" className="w-11 h-11 rounded-full object-cover" />
          : <div className="w-11 h-11 rounded-full bg-primary/20 grid place-items-center font-bold">{(first?.name || "?").slice(0, 1).toUpperCase()}</div>}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-foreground truncate">{first?.name || "Account"}{account.is_me ? " (you)" : ""}</p>
          <p className="text-xs text-muted-foreground truncate">{account.email_hint || "No email"}</p>
        </div>
        {onUnlink && (
          <Button variant="ghost" size="sm" onClick={onUnlink} className="text-red-400"><Unlink className="w-4 h-4 mr-1" />Unlink</Button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {APPS.map((a) => {
          const p = account.apps[a];
          return (
            <span key={a} className={`text-[11px] px-2 py-1 rounded-full ${p ? "bg-primary/15 text-foreground" : "bg-white/5 text-muted-foreground"}`}>
              {APP_LABEL[a]}{p?.handle ? ` @${p.handle}` : p ? "" : ": not set up"}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export default function AccountsCenterPage() {
  const navigate = useNavigate();
  const { center, error, reload } = useAccountsCenter();
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null);
  const [left, setLeft] = useState(0);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ account: Pick<CenterAccount, "apps" | "email_hint">; already: boolean } | null>(null);

  useEffect(() => {
    if (!code) return;
    const tick = () => {
      const s = Math.max(0, Math.round((new Date(code.expires_at).getTime() - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) setCode(null);
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [code]);

  const showCode = async () => {
    setBusy(true);
    try { setCode(await makeLinkCode()); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };

  const check = async () => {
    setBusy(true);
    const r = await peekLinkCode(typed);
    setBusy(false);
    if (!r.ok || !r.account) { toast.error(r.error || "That code didn't work"); return; }
    setPreview({ account: r.account, already: !!r.already_linked });
  };

  const link = async () => {
    setBusy(true);
    const r = await redeemLinkCode(typed);
    setBusy(false);
    if (!r.ok) { toast.error(r.error || "Couldn't link"); return; }
    toast.success("Accounts linked");
    setPreview(null);
    setTyped("");
    void reload();
  };

  const unlink = async (a: CenterAccount) => {
    const name = APPS.map((k) => a.apps[k]?.name).find(Boolean) || "this account";
    if (!window.confirm(`Unlink ${name}? Neither account will be able to post to the other's apps any more.`)) return;
    try { await unlinkCenterAccount(a.user_id); toast.success("Unlinked"); void reload(); } catch (e) { toast.error((e as Error).message); }
  };

  const me = center?.accounts.find((a) => a.is_me);
  const linked = center?.accounts.filter((a) => !a.is_me) ?? [];

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="liquid-glass-elevated safe-area-top">
        <div className="flex items-center gap-3 px-5 py-4">
          <button onClick={() => navigate(-1)} className="depth-press"><ArrowLeft className="w-5 h-5 text-foreground" /></button>
          <span className="text-headline text-foreground text-base flex-1">Accounts Center</span>
        </div>
      </div>

      <div className="px-5 py-4 space-y-5 max-w-xl mx-auto">
        <p className="text-sm text-muted-foreground">
          Link your Primegram X, XORA, PIXEL and Nuron accounts, even ones on different Gmail addresses. Linked accounts can share a new post to each other's apps when you tick them.
        </p>
        {error && <p className="text-sm text-red-400">{error}</p>}

        {me && (<section className="space-y-2"><h2 className="text-xs uppercase tracking-wide text-muted-foreground">This account</h2><AccountCard account={me} /></section>)}

        <section className="space-y-2">
          <h2 className="text-xs uppercase tracking-wide text-muted-foreground">Linked accounts ({linked.length} of 5)</h2>
          {linked.length === 0 && <p className="text-sm text-muted-foreground">No linked accounts yet.</p>}
          {linked.map((a) => <AccountCard key={a.user_id} account={a} onUnlink={() => unlink(a)} />)}
        </section>

        <section className="liquid-glass rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2"><Link2 className="w-4 h-4 text-primary" /><h2 className="text-sm font-semibold">Link another account</h2></div>
          <ol className="text-xs text-muted-foreground list-decimal pl-4 space-y-1">
            <li>Show a code here.</li>
            <li>Sign in to your other account in any of the four apps, open Accounts Center there and type the code.</li>
          </ol>
          {code ? (
            <div className="text-center space-y-2">
              <p className="text-3xl font-mono tracking-[0.3em] text-foreground">{code.code}</p>
              <p className="text-xs text-muted-foreground">Works once, for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}. Never give it to anyone else.</p>
              <Button variant="outline" size="sm" onClick={() => { void navigator.clipboard?.writeText(code.code); toast.success("Copied"); }}><Copy className="w-4 h-4 mr-1" />Copy</Button>
            </div>
          ) : (
            <Button className="w-full" disabled={busy || linked.length >= 5} onClick={showCode}>{linked.length >= 5 ? "Unlink one first" : "Show my code"}</Button>
          )}

          <div className="pt-2 border-t border-white/10 space-y-2">
            <p className="text-xs text-muted-foreground">Got a code from your other account?</p>
            <div className="flex gap-2">
              <Input value={typed} onChange={(e) => { setTyped(e.target.value.toUpperCase()); setPreview(null); }} placeholder="ABCD-EFGH" maxLength={9} className="font-mono tracking-widest" />
              <Button variant="outline" disabled={busy || typed.replace(/[^A-Za-z0-9]/g, "").length !== 8} onClick={check}>Check</Button>
            </div>
          </div>

          {preview && (
            <div className="space-y-3">
              <AccountCard account={preview.account} />
              {preview.already ? (
                <p className="text-sm text-muted-foreground">You're already linked with this account.</p>
              ) : (
                <>
                  <div className="flex gap-2 text-xs text-amber-300 bg-amber-500/10 rounded-xl p-3">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>Only link accounts that are both yours. Once linked, each account can post to the other's apps. Either one can unlink at any time.</span>
                  </div>
                  <Button className="w-full" disabled={busy} onClick={link}>Link this account</Button>
                </>
              )}
            </div>
          )}
        </section>

        {!!center?.recent.length && (
          <section className="space-y-2">
            <h2 className="text-xs uppercase tracking-wide text-muted-foreground">Recent sharing between accounts</h2>
            {center.recent.map((r, i) => (
              <p key={i} className="text-xs text-muted-foreground">
                {new Date(r.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}: {r.to_me ? "a linked account shared a post here" : "you shared a post"} from {APP_LABEL[r.source_app]} to {APP_LABEL[r.target_app]}{r.status === "failed" ? " (didn't go)" : ""}
              </p>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
