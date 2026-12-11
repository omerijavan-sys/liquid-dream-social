import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useRoles } from "@/hooks/useRole";

export type AdminQueue = { reports: number; chatReports: number; tickets: number; withdrawals: number; total: number };

const count = async (table: string, col: string, value: string) => {
  const { count: n } = await (supabase.from as unknown as (t: string) => any)(table) // eslint-disable-line @typescript-eslint/no-explicit-any
    .select("*", { count: "exact", head: true }).eq(col, value);
  return n ?? 0;
};

/** What's waiting for an admin: open reports, video chat reports, support tickets and payouts (refreshed every minute). */
export const useAdminQueue = () => {
  const { isAdmin, isModerator } = useRoles();
  const { data } = useQuery({
    queryKey: ["admin", "queue", isAdmin],
    enabled: isModerator,
    refetchInterval: 60_000,
    staleTime: 30_000,
    queryFn: async (): Promise<AdminQueue> => {
      const [reports, chatReports, tickets, withdrawals] = await Promise.all([
        count("reports", "status", "open"),
        count("video_chat_reports", "status", "open"),
        isAdmin ? count("support_tickets", "status", "open") : Promise.resolve(0),
        isAdmin ? count("withdrawal_requests", "status", "pending") : Promise.resolve(0),
      ]);
      return { reports, chatReports, tickets, withdrawals, total: reports + chatReports + tickets + withdrawals };
    },
  });
  return { isModerator, queue: data };
};
