import { errors, isSameOrigin, isUuid, jsonError } from "@/lib/api/http";
import { currentParticipantId } from "@/lib/session/participant";
import { hashReviewToken, newReviewToken } from "@/lib/session/review";
import { createAdminClient } from "@/lib/supabase/admin";

// Issues a link that reopens this participant's review pack after their
// cookie has expired. Only the hash of the token is stored. Asking again
// replaces the earlier link.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/s/[sessionId]/review-link">,
): Promise<Response> {
  if (!isSameOrigin(request)) return errors.forbiddenOrigin();
  const { sessionId } = await ctx.params;
  if (!isUuid(sessionId)) return errors.notFound("Session");

  // The cookie only: a link cannot be used to mint another link.
  const participantId = await currentParticipantId(sessionId);
  if (!participantId) return jsonError(401, "not_joined", "Join the session to continue.");

  const token = newReviewToken();
  const { data, error } = await createAdminClient()
    .from("participants")
    .update({ review_token_hash: hashReviewToken(token) })
    .eq("id", participantId)
    .eq("session_id", sessionId)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Creating a review link failed:", error.message);
    return errors.server();
  }
  if (!data) return jsonError(401, "not_joined", "Join the session to continue.");

  // The token travels in the fragment, which browsers do not send to servers
  // or include in referrer headers.
  return Response.json({ path: `/r/${sessionId}#t=${token}` });
}
