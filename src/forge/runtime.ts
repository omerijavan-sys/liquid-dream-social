import * as React from "react";
import { createRoot } from "react-dom/client";
import { compileModule } from "./compile";

/**
 * Runs inside the sandboxed iframe (no access to Primegram's page, cookies, storage or network).
 * The parent sends { type: "run", code }; this replies with { type: "ready" | "height" | "error" | "ran" }.
 */
const post = (m: Record<string, unknown>) => parent.postMessage({ aurora: true, ...m }, "*");

// A sandbox without an origin has no localStorage: give modules a harmless in-memory one.
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
for (const k of ["localStorage", "sessionStorage"]) { try { Object.defineProperty(window, k, { value: mem(), configurable: true }); } catch { /* ignore */ } }

class Guard extends React.Component<{ children: React.ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: Error) { return { err: e.message }; }
  componentDidCatch(e: Error) { post({ type: "error", message: e.message }); }
  render() { return this.state.err ? React.createElement("div", { style: { padding: 12, color: "#fda4af", font: "12px system-ui" } }, "This module crashed: " + this.state.err) : this.props.children; }
}

let root: ReturnType<typeof createRoot> | null = null;
const host = () => document.getElementById("root")!;

window.addEventListener("message", (e) => {
  if (e.source !== parent || !e.data || e.data.type !== "run" || typeof e.data.code !== "string") return;
  try {
    const C = compileModule(e.data.code);
    root?.unmount();
    root = createRoot(host());
    root.render(React.createElement(Guard, null, React.createElement(C)));
    post({ type: "ran" });
  } catch (err) {
    post({ type: "error", message: (err as Error).message });
  }
});
window.addEventListener("error", (e) => post({ type: "error", message: e.message }));
window.addEventListener("unhandledrejection", (e) => post({ type: "error", message: String((e.reason && e.reason.message) || e.reason) }));
new ResizeObserver(() => post({ type: "height", h: Math.ceil(document.documentElement.scrollHeight) })).observe(document.body);
post({ type: "ready" });
