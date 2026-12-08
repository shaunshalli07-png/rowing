import { errors, isSameOrigin, isUuid, jsonError } from "@/lib/api/http";
import { currentParticipantId } from "@/lib/session/participant";
import { createAdminClient } from "@/lib/supabase/admin";

// A participant in a student-paced session says they are done. Their answers
// are locked from here on: submit_response refuses a finished participant.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/s/[sessionId]/paced/finish">,
): Promise<Response> {
  if (!isSameOrigin(request)) return errors.forbiddenOrigin();
  const { sessionId } = await ctx.params;
  if (!isUuid(sessionId)) return errors.notFound("Session");

  const participantId = await currentParticipantId(sessionId);
  if (!participantId) return jsonError(401, "not_joined", "Join the session to continue.");

  const admin = createAdminClient();
  const { data: session } = await admin
    .from("sessions")
    .select("status, mode")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session) return errors.notFound("Session");
  if (session.mode !== "student_paced" || session.status !== "live") {
    return jsonError(409, "session_not_live", "This session is not taking answers.");
  }

  const { error } = await admin
    .from("participants")
    .update({ finished_at: new Date().toISOString() })
    .eq("id", participantId)
    .eq("session_id", sessionId)
    .is("finished_at", null);
  if (error) {
    console.error("Finishing failed:", error.message);
    return errors.server();
  }
  return Response.json({ ok: true });
}
