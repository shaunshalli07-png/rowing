import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@lectern/shared";
import { serverEnv } from "@/lib/env";

type AdminClient = ReturnType<typeof createClient<Database>>;

function build(): AdminClient {
  const env = serverEnv();
  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

let shared: AdminClient | null = null;

// Secret key client. It bypasses row level security, so it must only be used
// in server code that has already authorised the caller. Never import this
// from a client component.
//
// One client is shared by every request in a server process. It keeps no
// session and no user state, so sharing is safe, and building a client for
// each request was a measurable cost when 300 phones refetch at once
// (docs/LOADTEST.md).
export function createAdminClient(): AdminClient {
  shared ??= build();
  return shared;
}

// A client of its own, for code that opens and removes realtime channels and
// must not disturb another request's channel of the same name.
export function createDedicatedAdminClient(): AdminClient {
  return build();
}
