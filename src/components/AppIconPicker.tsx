import { useEffect, useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { toast } from "sonner";
import { Check, Lock } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ICON_SET_LEVEL, ICONS_PLAN, TIERS, usePremium } from "@/lib/premium";
import { TickIcon } from "@/components/VerifiedBadge";

const AppIcon = registerPlugin<{ set(o: { name: string }): Promise<void>; get(): Promise<{ name: string }> }>("AppIcon");
const ICONS = [
  { id: "Default", name: "Classic", img: "/icons/p-default.png" },
  { id: "Gold", name: "Gold", img: "/icons/p-gold.png" },
  { id: "Midnight", name: "Midnight", img: "/icons/p-midnight.png" },
  { id: "Violet", name: "Violet", img: "/icons/p-violet.png" },
  { id: "Emerald", name: "Emerald", img: "/icons/p-emerald.png" },
  { id: "Rose", name: "Rose", img: "/icons/p-rose.png" },
  { id: "Sky", name: "Sky", img: "/icons/p-sky.png" },
];
/** Prime X on colour gradients. */
const G_ICONS = [
  { id: "GAurora", name: "Aurora", img: "/icons/gaurora.png" },
  { id: "GSunset", name: "Sunset", img: "/icons/gsunset.png" },
  { id: "GOcean", name: "Ocean", img: "/icons/gocean.png" },
  { id: "GMint", name: "Mint", img: "/icons/gmint.png" },
  { id: "GRose", name: "Rose", img: "/icons/grose.png" },
  { id: "GInk", name: "Ink", img: "/icons/gink.png" },
];
/** Neon "Prime X" glass icons. */
const X_ICONS = [
  { id: "XViolet", name: "X Violet", img: "/icons/xviolet.png" },
  { id: "XBlue", name: "X Blue", img: "/icons/xblue.png" },
  { id: "XCyan", name: "X Cyan", img: "/icons/xcyan.png" },
  { id: "XGreen", name: "X Green", img: "/icons/xgreen.png" },
  { id: "XGold", name: "X Gold", img: "/icons/xgold.png" },
  { id: "XRed", name: "X Red", img: "/icons/xred.png" },
  { id: "XPink", name: "X Pink", img: "/icons/xpink.png" },
  { id: "XSilver", name: "X Silver", img: "/icons/xsilver.png" },
];

/** Founder icons: Ultra only. */
const F_ICONS = [
  { id: "FounderGold", name: "Founder Gold", img: "/icons/fgold.png" },
  { id: "FounderBlack", name: "Founder Silver", img: "/icons/fblack.png" },
];

type Icon = { id: string; name: string; img: string };
const SETS: { key: keyof typeof ICON_SET_LEVEL; title: string; desc: string; list: Icon[] }[] = [
  { key: "founder", title: "Founder", desc: "Ultra members only.", list: F_ICONS },
  { key: "neon", title: "Prime X · neon glass", desc: "Dark glass X with a glowing edge. Max and up.", list: X_ICONS },
  { key: "glass", title: "Prime X · colour glass", desc: "The X on a rich gradient. Pro and up.", list: G_ICONS },
  { key: "classic", title: "Classic", desc: "Pick the look that fits you. Any plan or the icons plan.", list: ICONS },
];

/** Android app only: choose which icon Primegram shows on your home screen. */
const AppIconPicker = () => {
  const [current, setCurrent] = useState("Default");
  const native = Capacitor.isNativePlatform();
  const navigate = useNavigate();
  const { canUseIcons, level, loading } = usePremium();
  // The icons plan on its own unlocks the Classic set.
  const myLevel = loading ? 4 : Math.max(level, canUseIcons ? 1 : 0);
  useEffect(() => { if (native) void AppIcon.get().then(r => setCurrent(r.name)).catch(() => undefined); }, [native]);
  if (!native) return null;
  const pick = async (id: string, need: number) => {
    // The classic icon is free so anyone can always switch back.
    if (id !== "Default" && myLevel < need) { navigate("/extreme?tab=verified"); return; }
    try { await AppIcon.set({ name: id }); setCurrent(id); toast.success("Icon changed. It may take a few seconds to update on your home screen."); }
    catch { toast.error("Couldn't change the icon. Update the app to the latest version."); }
  };
  const grid = (list: Icon[], need: number) => {
    const locked = myLevel < need;
    return (
      <div className="grid grid-cols-4 gap-3">
        {list.map(i => (
          <button key={i.id} onClick={() => void pick(i.id, need)} aria-label={i.name} className="flex flex-col items-center gap-1">
            <span className="relative flex h-14 w-14 items-center justify-center">
              <img src={i.img} alt="" className={`h-14 w-14 rounded-2xl shadow-lg ${locked && i.id !== "Default" ? "opacity-60" : ""}`} />
              {locked && i.id !== "Default" && <span className="absolute bottom-0.5 right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white"><Lock className="h-3 w-3" /></span>}
              {current === i.id && <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-400 text-black"><Check className="h-3 w-3" /></span>}
            </span>
            <span className="text-[11px] text-muted-foreground">{i.name}</span>
          </button>
        ))}
      </div>
    );
  };
  return (
    <div className="space-y-3">
      {myLevel < 4 && (
        <div className="liquid-glass relative z-10 rounded-2xl p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><TickIcon />More icons come with Premium</p>
          <p className="mt-1 text-xs text-muted-foreground">Classic icons come with any plan (from {TIERS[0].price} KES/month) or the {ICONS_PLAN.price} KES icons plan. Colour glass needs Pro, neon glass Max and Founder icons Ultra.</p>
          <button onClick={() => navigate("/extreme?tab=verified")} className="mt-3 w-full rounded-xl bg-[#0866FF] py-2.5 text-sm font-semibold text-white">See plans</button>
        </div>
      )}
      {SETS.map(set => (
        <div key={set.key} className="liquid-glass relative z-10 rounded-2xl p-4">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">{set.title}{myLevel < ICON_SET_LEVEL[set.key] && <Lock className="h-3.5 w-3.5 text-muted-foreground" />}</p>
          <p className="mb-3 text-xs text-muted-foreground">{set.desc}</p>
          {grid(set.list, ICON_SET_LEVEL[set.key])}
        </div>
      ))}
    </div>
  );
};
export default AppIconPicker;
