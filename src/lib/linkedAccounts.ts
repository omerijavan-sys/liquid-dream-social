import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type LinkedAccount = {
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  premium_tier: string | null;
  premium_until: string | null;
};

/** Accounts linked to the signed-in one (Accounts Center). */
export function useLinkedAccounts(enabled = true) {
  const [accounts, setAccounts] = useState<LinkedAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.rpc("my_linked_accounts");
    setAccounts((data ?? []) as LinkedAccount[]);
    setLoading(false);
  }, []);
  useEffect(() => { if (enabled) void reload(); }, [enabled, reload]);
  return { accounts, loading, reload };
}

/**
 * Links the signed-in account with another one saved on this device. The signed-in account makes a one-time code
 * and the other account, using its own sign-in, redeems it: both sides agree, and nobody can link an account they
 * aren't signed in to.
 */
export async function linkAccounts(otherId: string, asOther: <T>(userId: string, fn: (c: SupabaseClient) => Promise<T>) => Promise<T>) {
  const { data: code, error } = await supabase.rpc("account_link_code");
  if (error || !code) throw new Error(error?.message || "Couldn't start linking");
  await asOther(otherId, async (c) => {
    const { error: e } = await c.rpc("account_link_accept", { _code: code });
    if (e) throw new Error(e.message);
  });
}

export async function unlinkAccount(otherId: string) {
  const { error } = await supabase.rpc("account_unlink", { _other: otherId });
  if (error) throw new Error(error.message);
}
