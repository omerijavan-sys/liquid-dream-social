import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Accounts Center shared by Primegram X, XORA, PIXEL and Nuron (one sign-in system, so one set of links).
 * Linking: one account shows a short code, the person signs in to the other account (any of the apps, any device),
 * types the code, checks whose it is and confirms. Cross-posting: after a post is saved the usual way, the server copies
 * it to the ticked apps as that account's own post (supabase/migrations/20261225100000_accounts_center.sql).
 */

export type AppKey = "primegram" | "xora" | "pixel" | "nuron";
export const THIS_APP: AppKey = "primegram";
export const APP_LABEL: Record<AppKey, string> = { primegram: "Primegram X", xora: "XORA", pixel: "PIXEL", nuron: "Nuron" };

export type AppProfile = { handle: string | null; name: string | null; avatar: string | null } | null;
export type CenterAccount = {
  user_id: string;
  is_me: boolean;
  linked_at: string | null;
  email_hint: string | null;
  apps: Record<AppKey, AppProfile>;
};
export type CenterRecent = { source_app: AppKey; target_app: AppKey; from_me: boolean; to_me: boolean; owner_id: string; target_user: string; status: "posted" | "failed"; created_at: string };
export type Center = { me: string; accounts: CenterAccount[]; recent: CenterRecent[] };
export type ShareTarget = { user_id: string; app: AppKey; app_label: string; is_me: boolean; handle: string | null; name: string | null; avatar: string | null; blocked: string | null };
export type CrosspostResult = { user_id: string; app: AppKey; app_label: string; ok: boolean; id: string | null; error: string | null };

// The generated types don't know these functions yet.
const rpc = (fn: string, args?: Record<string, unknown>) =>
  (supabase.rpc as unknown as (f: string, a?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(fn, args);

export function useAccountsCenter() {
  const [center, setCenter] = useState<Center | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const { data, error: e } = await rpc("acct_center");
    if (e) setError(e.message);
    else { setError(null); setCenter(data as Center); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { center, error, reload };
}

export async function makeLinkCode(): Promise<{ code: string; expires_at: string }> {
  const { data, error } = await rpc("acct_link_code_new", { _app: THIS_APP });
  if (error) throw new Error(error.message);
  return data as { code: string; expires_at: string };
}

type CodeAnswer = { ok: boolean; error?: string; account?: Omit<CenterAccount, "is_me" | "linked_at">; already_linked?: boolean };

export async function peekLinkCode(code: string): Promise<CodeAnswer> {
  const { data, error } = await rpc("acct_link_code_peek", { _code: code });
  if (error) return { ok: false, error: error.message };
  return data as CodeAnswer;
}

export async function redeemLinkCode(code: string): Promise<CodeAnswer> {
  const { data, error } = await rpc("acct_link_code_redeem", { _code: code });
  if (error) return { ok: false, error: error.message };
  return data as CodeAnswer;
}

export async function unlinkCenterAccount(otherId: string) {
  const { error } = await rpc("account_unlink", { _other: otherId });
  if (error) throw new Error(error.message);
}

export function useShareTargets(enabled = true) {
  const [targets, setTargets] = useState<ShareTarget[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void rpc("acct_share_targets", { _from_app: THIS_APP }).then(({ data }) => { if (live) setTargets((data ?? []) as ShareTarget[]); });
    return () => { live = false; };
  }, [enabled]);
  return targets;
}

export const targetKey = (t: { user_id: string; app: string }) => `${t.app}:${t.user_id}`;
const PICK_KEY = "pgx-share-to";
export const rememberedPicks = (): string[] => { try { return JSON.parse(localStorage.getItem(PICK_KEY) || "[]"); } catch { return []; } };
export const rememberPicks = (keys: string[]) => { try { localStorage.setItem(PICK_KEY, JSON.stringify(keys)); } catch { /* private mode */ } };

/** Copies a saved post to the picked places. Never throws: returns what happened in each place. */
export async function crosspost(sourceId: string, picks: { user_id: string; app: AppKey }[]): Promise<CrosspostResult[]> {
  if (!picks.length) return [];
  const { data, error } = await rpc("acct_crosspost", { _source_app: THIS_APP, _source_id: sourceId, _targets: picks.map(({ user_id, app }) => ({ user_id, app })) });
  if (error) return picks.map((p) => ({ ...p, app_label: APP_LABEL[p.app], ok: false, id: null, error: error.message }));
  return (data ?? []) as CrosspostResult[];
}

/** One line for a toast: "Also posted to XORA and PIXEL" plus anything that didn't go. */
export function crosspostSummary(results: CrosspostResult[]): { ok: string | null; failed: string | null } {
  const done = results.filter((r) => r.ok).map((r) => r.app_label);
  const bad = results.filter((r) => !r.ok).map((r) => `${r.app_label}: ${r.error}`);
  return { ok: done.length ? `Also posted to ${[...new Set(done)].join(", ")}` : null, failed: bad.length ? `Not shared to ${bad.join("; ")}` : null };
}
