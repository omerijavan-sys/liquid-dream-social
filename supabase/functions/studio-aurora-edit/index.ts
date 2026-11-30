/**
 * Aurora Studio's "AI edit": the person says what they want, Aurora answers with edits that Studio makes on the phone.
 * Studio sends the key it got from "Sign in with Primegram" and a description of the project. No video or song is sent.
 * Deploy with verify_jwt = false: Studio has no Primegram session. The key is checked here, in the database.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { readPlan, readProject, readRequest, SYSTEM, userMessage } from "./plan.ts";

type Provider = { url: string; key: string | null; model: string; extra?: Record<string, unknown> };

/** The same free providers Aurora chat uses, in the same order. */
function providers(): Provider[] {
  const groq = Deno.env.get("GROQ_API_KEY"), gemini = Deno.env.get("GEMINI_API_KEY"), own = Deno.env.get("AI_API_KEY");
  const out: Provider[] = [];
  if (groq) out.push({ url: "https://api.groq.com/openai/v1/chat/completions", key: groq, model: Deno.env.get("GROQ_MODEL") ?? "openai/gpt-oss-120b", extra: { reasoning_effort: "low", include_reasoning: false } });
  if (gemini) out.push({ url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", key: gemini, model: Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-lite-latest", extra: { reasoning_effort: "low" } });
  if (own) out.push({ url: `${(Deno.env.get("AI_BASE_URL") ?? "https://api.openai.com/v1").replace(/\/$/, "")}/chat/completions`, key: own, model: Deno.env.get("AI_MODEL") ?? "gpt-4o-mini" });
  out.push({ url: "https://text.pollinations.ai/openai", key: null, model: "openai-fast" });
  return out;
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply({ error: "Send a request from Aurora Studio." }, 405);
  try {
    const raw = await req.text();
    if (raw.length > 40_000) return reply({ error: "This project is too big for Aurora. Try with fewer clips." }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return reply({ error: "That request didn't arrive whole." }, 400); }
    const request = readRequest(body?.request);
    const project = readProject(body?.project);
    if (!request) return reply({ error: "Tell Aurora what you want to change." }, 400);
    if (!project) return reply({ error: "Aurora needs a project with at least one video and no more than 60 clips." }, 400);

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
    const { data: turn, error } = await db.rpc("studio_ai_turn", { p_token: typeof body.token === "string" ? body.token : null });
    if (error) { console.error("turn failed:", error.message); return reply({ error: "Aurora is unavailable right now. Try again soon." }, 503); }
    if (turn === null) return reply({ error: "Sign in with Primegram again." }, 401);
    if (turn === "fast") return reply({ error: "That's a lot of edits at once. Try again in a minute." }, 429);
    if (turn !== "ok") return reply({ error: "You've used today's Aurora edits. They come back tomorrow." }, 429);

    const messages = [{ role: "system", content: SYSTEM }, { role: "user", content: userMessage(request, project) }];
    for (const p of providers()) {
      try {
        const r = await fetch(p.url, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(p.key ? { Authorization: `Bearer ${p.key}` } : {}) },
          body: JSON.stringify({ ...p.extra, model: p.model, messages }),
          signal: AbortSignal.timeout(20_000),
        });
        if (!r.ok) { console.error("AI provider failed:", p.model, r.status); continue; }
        const content = (await r.json())?.choices?.[0]?.message?.content;
        const plan = typeof content === "string" ? readPlan(content, project) : null;
        if (plan) return reply(plan);
        console.error("AI provider answered in the wrong shape:", p.model);
      } catch (e) {
        console.error("AI provider error:", p.model, e instanceof Error ? e.message : e);
      }
    }
    return reply({ error: "Aurora couldn't work that out just now. Please try again." }, 502);
  } catch (e) {
    console.error("studio edit error:", e instanceof Error ? e.message : e);
    return reply({ error: "Aurora is unavailable right now. Try again soon." }, 500);
  }
});
