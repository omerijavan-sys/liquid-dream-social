import { isPlayBuild } from "@/utils/playStore";
import { useNavigate } from "react-router-dom";
import { Activity, Archive, Bookmark, ChevronRight, Clock, Compass, Rocket, Settings, Star, Users, WalletCards } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

/** The ☰ menu on your own profile, like Instagram's: settings, activity, archive, saved, lists, plus Primegram extras. */
const ProfileMenuSheet = ({ open, onOpenChange, onShowSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onShowSaved: () => void }) => {
  const navigate = useNavigate();
  const go = (path: string) => { onOpenChange(false); navigate(path); };
  const items = [
    { icon: Settings, label: "Settings and privacy", onClick: () => go("/settings") },
    { icon: Activity, label: "Your activity", onClick: () => go("/settings?panel=activity") },
    { icon: Archive, label: "Archive", onClick: () => go("/settings?panel=archive") },
    { icon: Clock, label: "Time management", onClick: () => go("/settings?panel=time") },
    { icon: Bookmark, label: "Saved", onClick: onShowSaved },
    { icon: Users, label: "Close friends", onClick: () => go("/settings?panel=close_friends") },
    { icon: Star, label: "Favorites", onClick: () => go("/settings?panel=favorites") },
    { icon: WalletCards, label: "Wallet", onClick: () => go("/wallet") },
    { icon: Rocket, label: "Prime Extreme", onClick: () => go("/extreme") },
    { icon: Compass, label: "Discover people and drops", onClick: () => go("/discover") },
  ].filter((i) => !isPlayBuild() || (i.label !== "Wallet" && i.label !== "Prime Extreme"));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-3xl pb-[max(1rem,env(safe-area-inset-bottom))]">
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-muted-foreground/40" />
        <nav className="divide-y divide-border/40">
          {items.map(({ icon: Icon, label, onClick }) => (
            <button key={label} type="button" onClick={onClick} className="flex w-full items-center gap-4 px-1 py-3.5 text-left active:bg-secondary/60">
              <Icon className="h-6 w-6 text-foreground" strokeWidth={1.6} />
              <span className="flex-1 text-[15px] text-foreground">{label}</span>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  );
};

export default ProfileMenuSheet;
