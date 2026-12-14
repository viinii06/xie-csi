import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseKey, supabaseUrl } from "./config";

// Signed-out Supabase client for public pages and actions (event pages, registration).
// It reads no cookies, so it never depends on who is visiting; Row Level Security
// treats it as the anon role.
export function createSupabasePublicClient() {
  return createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
