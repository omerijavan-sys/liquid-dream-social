import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";

/** `now_playing` was added after the generated types; this untyped handle avoids regenerating them. */
export const looseDb = supabase as unknown as SupabaseClient;
