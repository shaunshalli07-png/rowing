import "server-only";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { errors, isSameOrigin } from "./http";

export type PresenterContext = {
  user: CurrentUser;
  // Acts as the signed in presenter, so row level security applies.
  supabase: Awaited<ReturnType<typeof createClient>>;
};

// Start of every presenter route handler. Returns a Response when the caller
// is not allowed to continue.
export async function presenter(
  request: Request,
): Promise<{ ok: true; ctx: PresenterContext } | { ok: false; response: Response }> {
  if (request.method !== "GET" && !isSameOrigin(request)) {
    return { ok: false, response: errors.forbiddenOrigin() };
  }
  const user = await getCurrentUser();
  if (!user) return { ok: false, response: errors.unauthorised() };
  return { ok: true, ctx: { user, supabase: await createClient() } };
}
