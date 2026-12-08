import { errors, isUuid } from "@/lib/api/http";
import { createAdminClient } from "@/lib/supabase/admin";

// The session's current version and nothing else. Polled by every client
// that cannot hold a socket, so the CDN may cache it for one second. It needs
// no cookie for that reason: a version number reveals nothing, and the
// session id is an unguessable UUID.
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/s/[sessionId]/version">,
): Promise<Response> {
  const { sessionId } = await ctx.params;
  if (!isUuid(sessionId)) return errors.notFound("Session");

  const { data } = await createAdminClient()
    .from("sessions")
    .select("state_version")
    .eq("id", sessionId)
    .maybeSingle();
  if (!data) return errors.notFound("Session");

  return Response.json(
    { v: data.state_version },
    { headers: { "Cache-Control": "public, max-age=0, s-maxage=1" } },
  );
}
