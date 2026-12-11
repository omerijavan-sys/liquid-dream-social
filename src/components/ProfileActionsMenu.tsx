import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Ban, BellOff, Flag, Link2, MessageSquareWarning, MoreHorizontal, Star, UserMinus, Users } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { invalidateBlocked } from "@/utils/blocks";
import { isOnList, setOnList, type PersonList } from "@/lib/people";
import { removeFollower } from "@/lib/follow";
import ReportDialog from "@/components/ReportDialog";

type ListState = Record<PersonList, boolean>;
const EMPTY: ListState = { close_friends: false, user_restricts: false, user_mutes: false, user_favorites: false };

/** The ⋯ menu on someone else's profile, like Instagram's: lists, restrict, mute, remove follower, report and block. */
const ProfileActionsMenu = ({ me, userId, name, followsYou, onFollowerRemoved }: {
  me: string; userId: string; name: string; followsYou: boolean; onFollowerRemoved: () => void;
}) => {
  const navigate = useNavigate();
  const [lists, setLists] = useState<ListState>(EMPTY);
  const [reportOpen, setReportOpen] = useState(false);

  const loadLists = async () => {
    const keys = Object.keys(EMPTY) as PersonList[];
    const values = await Promise.all(keys.map((k) => isOnList(me, k, userId).catch(() => false)));
    setLists(Object.fromEntries(keys.map((k, i) => [k, values[i]])) as ListState);
  };
  useEffect(() => { void loadLists(); }, [me, userId]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = async (list: PersonList, done: [string, string]) => {
    const on = !lists[list];
    try {
      await setOnList(me, list, userId, on);
      setLists((l) => ({ ...l, [list]: on }));
      toast.success(on ? done[0] : done[1]);
    } catch (e) { toast.error((e as { message?: string })?.message || "Couldn't update"); }
  };

  const block = async () => {
    if (!window.confirm(`Block ${name}? They won't be able to see your profile or content, follow you or message you. They won't be told.`)) return;
    const { error } = await supabase.from("user_blocks" as never).upsert({ blocker_id: me, blocked_id: userId } as never);
    if (error) { toast.error("Couldn't block this account"); return; }
    invalidateBlocked();
    toast.success("Blocked. Manage in Settings › Blocked.");
    navigate(-1);
  };

  const removeThem = async () => {
    if (!window.confirm(`Remove ${name} as a follower? They won't be told.`)) return;
    try { await removeFollower(userId); toast.success("Follower removed"); onFollowerRemoved(); }
    catch { toast.error("Couldn't remove this follower"); }
  };

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/profile/${userId}`); toast.success("Profile link copied"); }
    catch { toast.error("Couldn't copy link"); }
  };

  return (
    <>
      <DropdownMenu onOpenChange={(o) => { if (o) void loadLists(); }}>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label="More options" className="depth-press rounded-xl liquid-glass px-3 py-2 text-foreground"><MoreHorizontal className="h-4 w-4" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem onClick={() => void toggle("close_friends", [`Added ${name} to Close friends`, `Removed ${name} from Close friends`])}>
            <Users className="mr-2 h-4 w-4" />{lists.close_friends ? "Remove from Close friends" : "Add to Close friends"}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void toggle("user_favorites", [`Added ${name} to Favorites`, `Removed ${name} from Favorites`])}>
            <Star className="mr-2 h-4 w-4" />{lists.user_favorites ? "Remove from Favorites" : "Add to Favorites"}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void toggle("user_mutes", [`Muted ${name}'s posts and stories`, `Unmuted ${name}`])}>
            <BellOff className="mr-2 h-4 w-4" />{lists.user_mutes ? "Unmute" : "Mute posts and stories"}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void toggle("user_restricts", [`Restricted ${name}. Their new comments on your posts only show to them.`, `Unrestricted ${name}`])}>
            <MessageSquareWarning className="mr-2 h-4 w-4" />{lists.user_restricts ? "Unrestrict" : "Restrict"}
          </DropdownMenuItem>
          {followsYou && <DropdownMenuItem onClick={() => void removeThem()}><UserMinus className="mr-2 h-4 w-4" />Remove follower</DropdownMenuItem>}
          <DropdownMenuItem onClick={() => void copyLink()}><Link2 className="mr-2 h-4 w-4" />Copy profile URL</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setReportOpen(true)} className="text-destructive focus:text-destructive"><Flag className="mr-2 h-4 w-4" />Report</DropdownMenuItem>
          <DropdownMenuItem onClick={() => void block()} className="text-destructive focus:text-destructive"><Ban className="mr-2 h-4 w-4" />Block</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} targetType="user" targetId={userId} />
    </>
  );
};

export default ProfileActionsMenu;
