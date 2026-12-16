import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { rpc, table } from "../shared/ui";

/** Can this creator post for subscribers? They need a subscription price and an active payout account (the server checks too). */
export const useCanPostForSubscribers = (userId: string | undefined): boolean => {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (!userId) { setOk(false); return; }
    let dead = false;
    void (async () => {
      try {
        const [{ data: cp }, { data: acct }] = await Promise.all([
          table("creator_profiles").select("monthly_price").eq("user_id", userId).maybeSingle(),
          supabase.from("creator_payout_accounts").select("active, paystack_subaccount_code").eq("user_id", userId).maybeSingle(),
        ]);
        if (!dead) setOk(Number((cp as { monthly_price?: number } | null)?.monthly_price ?? 0) > 0 && !!acct?.active && !!acct.paystack_subaccount_code);
      } catch { if (!dead) setOk(false); }
    })();
    return () => { dead = true; };
  }, [userId]);
  return ok;
};

/** How many subscriber-only items a creator has (anyone can see the number, not the content). */
export const subscriberContentCount = async (creatorId: string): Promise<number> => {
  const { data } = await rpc<number>("subscriber_content_count", { _creator: creatorId });
  return Number(data ?? 0);
};

export const isActiveSubscriber = async (creatorId: string): Promise<boolean> => {
  const { data } = await rpc<boolean>("is_active_subscriber", { _creator: creatorId });
  return data === true;
};
