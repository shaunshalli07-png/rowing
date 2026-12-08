import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@lectern/shared";
import { publicEnv } from "@/lib/env-public";

// Browser client. It holds the publishable key only, which reads nothing from
// Postgres for visitors who are not signed in (security rule 7.2).
export function createClient() {
  return createBrowserClient<Database>(publicEnv.supabaseUrl, publicEnv.supabasePublishableKey);
}
