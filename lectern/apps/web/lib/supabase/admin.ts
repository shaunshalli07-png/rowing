import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@lectern/shared";
import { serverEnv } from "@/lib/env";

// Secret key client. It bypasses row level security, so it must only be used
// in server code that has already authorised the caller. Never import this
// from a client component.
export function createAdminClient() {
  const env = serverEnv();
  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
