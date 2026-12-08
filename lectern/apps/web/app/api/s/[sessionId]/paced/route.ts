import { NO_STORE, errors, isUuid, jsonError } from "@/lib/api/http";
import { assemblePacedState, type RawPacedState } from "@/lib/session/paced-state";
import { currentParticipantId } from "@/lib/session/participant";
import { needsFreshUrl, signSessionSlideUrls } from "@/lib/session/urls";
import { createAdminClient } from "@/lib/supabase/admin";

// Student-paced state: every item, with this participant's own answers. One
// database round trip. Answer keys are removed by assemblePacedState.
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/s/[sessionId]/paced">,
): Promise<Response> {
  const { sessionId } = await ctx.params;
  if (!isUuid(sessionId)) return errors.notFound("Session");

  const participantId = await currentParticipantId(sessionId);
  if (!participantId) return notJoined();

  const admin = createAdminClient();
  const load = async () => {
    const { data, error } = await admin.rpc("paced_state_raw", {
      p_session_id: sessionId,
      p_participant_id: participantId,
    });
    if (error) throw new Error(error.message);
    return data as RawPacedState | null;
  };

  try {
    let raw = await load();
    if (!raw) return errors.notFound("Session");
    if (!raw.participant) return notJoined();
    if (raw.session.mode !== "student_paced") {
      return jsonError(409, "not_student_paced", "This session is led by the presenter.");
    }

    // Long sessions outlive a signed URL: renew the batch when it is close.
    const slides = raw.items.filter((item) => item.type === "slide");
    if (
      raw.session.status === "live" &&
      slides.some((slide) => !slide.image_url || needsFreshUrl(slide.image_url_expires_at))
    ) {
      await signSessionSlideUrls(sessionId);
      raw = (await load()) ?? raw;
    }

    return Response.json(assemblePacedState(raw), { headers: NO_STORE });
  } catch (error) {
    console.error("Paced state failed:", error instanceof Error ? error.message : error);
    return errors.server();
  }
}

function notJoined(): Response {
  return jsonError(401, "not_joined", "Join the session to continue.");
}
