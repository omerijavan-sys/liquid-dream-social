import { supabase } from "@/integrations/supabase/client";
import { AutoTranslator } from "./autoTranslate";
import { EVENT, getAppLanguage } from "./appLanguage";

/** Asks the shared `translate` function for phrases this device hasn't seen yet. */
export const fetchTranslations = async (lang: string, texts: string[]): Promise<Record<string, string>> => {
  const { data, error } = await supabase.functions.invoke("translate", { body: { lang, texts } });
  if (error) throw error;
  return (data?.translations ?? {}) as Record<string, string>;
};

let translator: AutoTranslator | null = null;

/** Starts showing the app in the saved language, and follows changes made in Settings. Called once at startup. */
export function startLanguage() {
  if (translator || typeof window === "undefined") return;
  translator = new AutoTranslator(fetchTranslations);
  translator.start(getAppLanguage());
  window.addEventListener(EVENT, (e) => translator?.start(String((e as CustomEvent).detail || "en")));
}
