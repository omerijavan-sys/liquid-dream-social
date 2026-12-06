import { supabase } from "@/integrations/supabase/client";

export type ForgeCategory = "widget" | "mini-app" | "automation" | "diagnostic";
export interface ForgeModule { id: string; name: string; description: string; category: ForgeCategory; code: string }
export interface SavedModule extends ForgeModule { rowId: string; slug: string; version: number; mounted: boolean; updated_at: string }

export const CATEGORIES: ForgeCategory[] = ["widget", "mini-app", "automation", "diagnostic"];
const MAX_CODE = 60000;
const BLOCK = /<aurora_module>([\s\S]*?)<\/aurora_module>/g;

/** Models sometimes put real newlines inside JSON strings. Escape them so the block still parses. */
const repairJson = (s: string): string => {
  let out = "", inStr = false, esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) { esc = false; out += ch; continue; }
      if (ch === "\\") { esc = true; out += ch; continue; }
      if (ch === '"') { inStr = false; out += ch; continue; }
      out += ch === "\n" ? "\\n" : ch === "\r" ? "\\r" : ch === "\t" ? "\\t" : ch;
    } else { if (ch === '"') inStr = true; out += ch; }
  }
  return out;
};

export type ParsedBlock = { module: ForgeModule; error?: undefined } | { module?: undefined; error: string };

/** Checks one block's JSON and returns a clean module, or a readable reason it can't be used. */
export function parseBlock(raw: string): ParsedBlock {
  let t = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let o: Record<string, unknown>;
  try { o = JSON.parse(t); } catch { try { o = JSON.parse(repairJson(t)); } catch { return { error: "The module block wasn't valid JSON." }; } }
  const id = String(o.id ?? "").trim().toLowerCase();
  const name = String(o.name ?? "").trim();
  const description = String(o.description ?? "").trim().slice(0, 300);
  const category = String(o.category ?? "") as ForgeCategory;
  const code = typeof o.code === "string" ? o.code : "";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || id.length > 60) return { error: "The module id must be a kebab-case slug." };
  if (!name || name.length > 80) return { error: "The module needs a name (up to 80 characters)." };
  if (!CATEGORIES.includes(category)) return { error: `Unknown category "${category}".` };
  if (code.length < 20) return { error: "The module has no code." };
  if (code.length > MAX_CODE) return { error: "The module is too large (60 KB max)." };
  return { module: { id, name, description, category, code } };
}

/** All complete modules in a message, plus any problems found. */
export function extractModules(text: string): { modules: ForgeModule[]; errors: string[] } {
  const modules: ForgeModule[] = [], errors: string[] = [];
  for (const m of text.matchAll(BLOCK)) {
    const r = parseBlock(m[1]);
    if (r.module) modules.push(r.module); else errors.push(r.error);
  }
  return { modules, errors };
}

/** Removes module blocks (and a half-streamed one) so they never show as raw JSON or get read aloud. */
export const stripModules = (text: string): string =>
  text.replace(BLOCK, "").replace(/<aurora_module>[\s\S]*$/, "").replace(/\n{3,}/g, "\n\n").trim();

export const hasModule = (text: string) => text.includes("<aurora_module>");

/** Friendly warnings about code that the sandbox will block anyway. */
export function lintModule(code: string): string[] {
  const rules: [RegExp, string][] = [
    [/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/, "Uses the network, which the sandbox blocks."],
    [/\blocalStorage\b|\bsessionStorage\b|document\.cookie|indexedDB/, "Uses browser storage; it will only last while the module is open."],
    [/\beval\s*\(|new Function|import\s*\(/, "Uses dynamic code loading."],
    [/window\.(parent|top)\b|\bparent\.|\btop\./, "Tries to reach outside the sandbox."],
    [/<script|javascript:/i, "Contains script injection patterns."],
    [/from\s+['"](?!react|react\/jsx-runtime|react-dom)[^'"]+['"]/, "Imports a package other than React."],
  ];
  return rules.filter(([re]) => re.test(code)).map(([, m]) => m);
}

// ---- saved modules (Supabase, owner only) ----
const db = supabase as unknown as { from: (t: string) => any; rpc: (f: string, a?: unknown) => Promise<{ data: unknown }> };
type Row = { id: string; slug: string; name: string; description: string; category: ForgeCategory; code: string; version: number; mounted: boolean; updated_at: string };
const toSaved = (r: Row): SavedModule => ({ rowId: r.id, id: r.slug, slug: r.slug, name: r.name, description: r.description, category: r.category, code: r.code, version: r.version, mounted: r.mounted, updated_at: r.updated_at });

export async function canForge(): Promise<boolean> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return false;
  const { data } = await db.rpc("aurora_can_forge", { uid: u.user.id });
  return data === true;
}

export async function listModules(): Promise<SavedModule[]> {
  const { data, error } = await db.from("aurora_modules").select("*").order("updated_at", { ascending: false });
  if (error) throw new Error("Couldn't load your modules.");
  return ((data ?? []) as Row[]).map(toSaved);
}

/** Saves a module; saving the same id again makes a new version of it. */
export async function saveModule(m: ForgeModule): Promise<SavedModule> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error("Please sign in first.");
  const { data: ex } = await db.from("aurora_modules").select("id, version, mounted").eq("slug", m.id).maybeSingle();
  const body = { name: m.name, description: m.description, category: m.category, code: m.code, updated_at: new Date().toISOString() };
  const q = ex
    ? db.from("aurora_modules").update({ ...body, version: (ex.version as number) + 1 }).eq("id", ex.id)
    : db.from("aurora_modules").insert({ ...body, slug: m.id, owner_id: u.user.id });
  const { data, error } = await q.select("*").single();
  if (error) throw new Error(error.code === "42501" ? "Forge is only available to the founder account." : "Couldn't save the module.");
  return toSaved(data as Row);
}

export async function setMounted(rowId: string, mounted: boolean): Promise<void> {
  const { error } = await db.from("aurora_modules").update({ mounted }).eq("id", rowId);
  if (error) throw new Error("Couldn't update the HUD.");
}

export async function deleteModule(rowId: string): Promise<void> {
  const { error } = await db.from("aurora_modules").delete().eq("id", rowId);
  if (error) throw new Error("Couldn't delete the module.");
}
