import { NO_STORE, errors, isUuid, jsonError } from "@/lib/api/http";
import { currentParticipantId } from "@/lib/session/participant";
import {
  assembleParticipantState,
  type RawParticipantState,
} from "@/lib/session/participant-state";
import { needsFreshUrl, signSessionSlideUrls } from "@/lib/session/urls";
import { createAdminClient } from "@/lib/supabase/admin";

// Participant state (build plan section 8.3). One database round trip. The
// answer key and results are removed by assembleParticipantState unless the
// item has been revealed.
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/s/[sessionId]/state">,
): Promise<Response> {
  const { sessionId } = await ctx.params;
  if (!isUuid(sessionId)) return errors.notFound("Session");

  const participantId = await currentParticipantId(sessionId);
  if (!participantId) return notJoined();

  const admin = createAdminClient();
  const load = async () => {
    const { data, error } = await admin.rpc("participant_state_raw", {
      p_session_id: sessionId,
      p_participant_id: participantId,
    });
    if (error) throw new Error(error.message);
    return data as RawParticipantState | null;
  };

  try {
    let raw = await load();
    if (!raw) return errors.notFound("Session");
    if (!raw.participant_exists) return notJoined();

    // Long sessions outlive a signed URL: renew the batch when it is close.
    const urls = [raw.item, raw.next].filter((item) => item?.type === "slide");
    const expiring = raw.item?.type === "slide" && needsFreshUrl(raw.item.image_url_expires_at);
    if (raw.session.status === "live" && (expiring || urls.some((item) => !item?.image_url))) {
      await signSessionSlideUrls(sessionId);
      raw = (await load()) ?? raw;
    }

    return Response.json(assembleParticipantState(raw), { headers: NO_STORE });
  } catch (error) {
    console.error("Participant state failed:", error instanceof Error ? error.message : error);
    return errors.server();
  }
}

function notJoined(): Response {
  return jsonError(401, "not_joined", "Join the session to continue.");
}
