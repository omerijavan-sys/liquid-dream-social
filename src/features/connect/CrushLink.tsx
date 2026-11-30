/** An Aurora Crush link on a post: the switch on New Post, and the button readers tap. */
import { Heart } from "lucide-react";
import { openLink } from "@/utils/openLink";
import { cleanHandle, CRUSH_SITE, crushLink, isHandle } from "./links";

const SAVED = "primegram:crush-handle";

export const savedHandle = () => {
  try {
    return localStorage.getItem(SAVED) ?? "";
  } catch {
    return "";
  }
};

export const rememberHandle = (handle: string) => {
  try {
    localStorage.setItem(SAVED, handle);
  } catch {
    /* storage blocked */
  }
};

export function CrushLinkRow({ on, handle, onToggle, onHandle }: { on: boolean; handle: string; onToggle: (on: boolean) => void; onHandle: (handle: string) => void }) {
  return (
    <div className="liquid-glass rounded-2xl p-3 relative z-10">
      <button type="button" aria-pressed={on} onClick={() => onToggle(!on)} className="depth-press flex w-full items-center gap-2 text-left text-sm font-medium text-foreground">
        <Heart className={`w-4 h-4 ${on ? "fill-rose-400 text-rose-400" : "text-rose-400"}`} />
        <span className="flex-1">Add my Aurora Crush link</span>
        <span className="text-xs text-muted-foreground">{on ? "On" : "Off"}</span>
      </button>
      {on && (
        <div className="mt-3 space-y-2">
          <label className="block text-xs text-muted-foreground" htmlFor="crush-handle">Your Aurora Crush name</label>
          <input
            id="crush-handle"
            value={handle}
            onChange={(e) => onHandle(cleanHandle(e.target.value))}
            autoCapitalize="none"
            autoCorrect="off"
            placeholder="for example amani_ke"
            className="w-full rounded-xl bg-secondary/60 px-3 py-2 text-sm text-foreground outline-none"
          />
          <p className="text-xs text-muted-foreground">
            {isHandle(handle) ? <>Your post will carry<span className="block break-all text-foreground">{crushLink(handle).replace("https://", "")}</span></> : "3 to 20 letters, numbers or underscores."}
          </p>
          <p className="text-xs text-muted-foreground">
            Aurora Crush is for people 18 and over.{" "}
            <button type="button" onClick={() => void openLink(CRUSH_SITE)} className="font-semibold text-primary underline underline-offset-2">No link yet? Make one</button>
          </p>
        </div>
      )}
    </div>
  );
}

export function CrushLinkButton({ url, username }: { url: string; username: string }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); void openLink(url); }}
      aria-label={`Send ${username} an anonymous note on Aurora Crush, 18 and over`}
      className="depth-press flex w-full items-center justify-center gap-2 rounded-xl bg-rose-500/15 px-3 py-2.5 text-sm font-semibold text-rose-300"
    >
      <Heart className="h-4 w-4 shrink-0" />
      <span>Send an anonymous note</span>
      <span className="shrink-0 text-xs font-normal opacity-70">18+</span>
    </button>
  );
}
