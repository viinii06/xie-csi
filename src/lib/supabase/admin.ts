import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseUrl } from "./config";

const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

export const isAdminConfigured = Boolean(supabaseUrl && serviceKey);

// Service-role client: bypasses Row Level Security, so it is server-only and used
// only for narrow bookkeeping the public must not do itself (e.g. marking that a
// confirmation email went out, issuing member sign-in codes). Never use it to read
// data for a page.
export function createSupabaseAdminClient() {
  if (!isAdminConfigured) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
