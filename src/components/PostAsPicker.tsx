import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type AdminGroup = { id: string; name: string; avatar_url: string | null };
const rpc = supabase.rpc.bind(supabase) as unknown as (f: string) => Promise<{ data: unknown }>;

/** "Post as": yourself, or a group you're an admin of (only shows when you admin at least one group). */
const PostAsPicker = ({ value, onChange, me }: { value: string | null; onChange: (groupId: string | null) => void; me?: { name: string; avatar?: string | null } }) => {
  const [groups, setGroups] = useState<AdminGroup[]>([]);
  useEffect(() => { void rpc("my_admin_groups").then(({ data }) => setGroups((data ?? []) as AdminGroup[])); }, []);
  if (!groups.length) return null;
  const chip = (on: boolean) => `flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? "border-primary bg-primary/15 text-foreground" : "border-border bg-secondary/40 text-muted-foreground"}`;
  return (
    <div className="relative z-10">
      <p className="mb-1.5 text-caption text-muted-foreground">Post as</p>
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none" role="radiogroup" aria-label="Post as">
        <button type="button" role="radio" aria-checked={!value} onClick={() => onChange(null)} className={chip(!value)}>
          <span className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-secondary text-[10px]">{me?.avatar ? <img src={me.avatar} alt="" className="h-full w-full object-cover" /> : (me?.name || "Y")[0].toUpperCase()}</span>
          {me?.name || "You"}
        </button>
        {groups.map((g) => (
          <button key={g.id} type="button" role="radio" aria-checked={value === g.id} onClick={() => onChange(g.id)} className={chip(value === g.id)}>
            <span className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-secondary">{g.avatar_url ? <img src={g.avatar_url} alt="" className="h-full w-full object-cover" /> : <Users className="h-3.5 w-3.5" />}</span>
            {g.name}
          </button>
        ))}
      </div>
      {value && <p className="mt-1 text-[11px] text-muted-foreground">Shows on the feed as the group, with your name underneath.</p>}
    </div>
  );
};

export default PostAsPicker;
