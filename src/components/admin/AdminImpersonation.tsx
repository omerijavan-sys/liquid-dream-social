import { useQuery } from "@tanstack/react-query";
import { Loader2, ShieldAlert } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

type Alert = { protected_id: string; protected_username: string | null; lookalike_id: string; lookalike_username: string | null; lookalike_display_name: string | null; lookalike_created_at: string };

/** Accounts whose name copies a protected (Max or Ultra) member: review and ban from Users. */
const AdminImpersonation = ({ glass }: { glass: string }) => {
  const navigate = useNavigate();
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "impersonation"],
    queryFn: async (): Promise<Alert[]> => {
      const { data, error } = await supabase.rpc("admin_impersonation_alerts" as never);
      if (error) throw error;
      return (data as unknown as Alert[]) ?? [];
    },
  });
  if (isLoading) return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  if (error) return <p className="text-sm text-destructive">{(error as Error).message}</p>;
  const rows = data ?? [];
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Max and Ultra members are protected: any account using the same name or username (ignoring case, numbers, dots and spaces) shows here.</p>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">No lookalike accounts found.</p>}
      {rows.map(r => (
        <Card key={`${r.protected_id}-${r.lookalike_id}`} className={glass}>
          <CardContent className="flex items-center gap-3 p-3">
            <ShieldAlert className="h-5 w-5 shrink-0 text-amber-400" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="truncate"><b>@{r.lookalike_username ?? "?"}</b> {r.lookalike_display_name ? `(${r.lookalike_display_name})` : ""} looks like <b>@{r.protected_username ?? "?"}</b></p>
              <p className="text-xs text-muted-foreground">Joined {new Date(r.lookalike_created_at).toLocaleDateString()}</p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => navigate(`/profile/${r.lookalike_id}`)}>View</Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
};
export default AdminImpersonation;
