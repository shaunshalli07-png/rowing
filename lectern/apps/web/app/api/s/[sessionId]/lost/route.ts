import { errors, isSameOrigin, isUuid, jsonError } from "@/lib/api/http";
import { currentParticipantId } from "@/lib/session/participant";
import { createAdminClient } from "@/lib/supabase/admin";

const FAILURES: Record<string, { status: number; message: string }> = {
  session_not_found: { status: 404, message: "This session no longer exists." },
  session_not_live: { status: 409, message: "This session is not running." },
  not_a_participant: { status: 401, message: "Join the session again to continue." },
  not_a_slide: { status: 409, message: "The presenter has moved on from that slide." },
};

// Toggles "I'm lost" for the slide being shown. The server decides which
// slide that is: the request names none.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/s/[sessionId]/lost">,
): Promise<Response> {
  if (!isSameOrigin(request)) return errors.forbiddenOrigin();
  const { sessionId } = await ctx.params;
  if (!isUuid(sessionId)) return errors.notFound("Session");

  const participantId = await currentParticipantId(sessionId);
  if (!participantId) return jsonError(401, "not_joined", "Join the session to continue.");

  const { data, error } = await createAdminClient().rpc("toggle_lost", {
    p_session_id: sessionId,
    p_participant_id: participantId,
  });
  if (error) {
    console.error("Toggling the lost flag failed:", error.message);
    return errors.server();
  }
  const outcome = data as { flagged?: boolean; error?: string };
  if (outcome.error) {
    const known = FAILURES[outcome.error];
    return known ? jsonError(known.status, outcome.error, known.message) : errors.server();
  }
  return Response.json({ flagged: outcome.flagged === true });
}
