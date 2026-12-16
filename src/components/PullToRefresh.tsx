import { useRef, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";

/** Wraps a page's content with Instagram-style pull down to refresh. */
const PullToRefresh = ({ onRefresh, children, className, top = 56 }: { onRefresh: () => Promise<unknown> | void; children: ReactNode; className?: string; top?: number }) => {
  const ref = useRef<HTMLDivElement>(null);
  const { pull, refreshing, ready } = usePullToRefresh(ref, onRefresh);
  return (
    <div ref={ref} className={`relative ${className ?? ""}`}>
      {(pull > 0 || refreshing) && (
        <div className="pointer-events-none fixed inset-x-0 z-40 flex justify-center" style={{ top, transform: `translateY(${Math.max(0, pull - 36)}px)` }} aria-live="polite">
          <div className="liquid-glass-elevated flex h-9 w-9 items-center justify-center rounded-full">
            <RefreshCw className={`h-4 w-4 text-primary ${refreshing ? "animate-spin" : ""}`} style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)`, opacity: ready ? 1 : 0.6 }} />
            <span className="sr-only">{refreshing ? "Refreshing" : ready ? "Release to refresh" : "Pull to refresh"}</span>
          </div>
        </div>
      )}
      <div style={pull ? { transform: `translateY(${pull}px)`, transition: refreshing ? "transform .2s" : "none" } : { transition: "transform .25s" }}>
        {children}
      </div>
    </div>
  );
};

export default PullToRefresh;
