import { can } from "@lectern/shared";
import { NO_STORE, errors, isUuid, jsonError } from "@/lib/api/http";
import { assemblePacedState, type RawPacedState } from "@/lib/session/paced-state";
import { reviewParticipantId } from "@/lib/session/review";
import { needsFreshUrl, signSessionSlideUrls } from "@/lib/session/urls";
import { createAdminClient } from "@/lib/supabase/admin";

// The review pack: after the session has ended, every slide and question
// with this participant's own answers, the correct answers and explanations.
// The participant is taken from the cookie or the review link token, so
// nobody can ask for someone else's pack.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/s/[sessionId]/review">,
): Promise<Response> {
  const { sessionId } = await ctx.params;
  if (!isUuid(sessionId)) return errors.notFound("Session");

  const participantId = await reviewParticipantId(sessionId, request);
  if (!participantId) return notYours();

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
    if (!raw.participant) return notYours();
    // Answer keys are only ever sent once the session is over.
    if (raw.session.status !== "ended") {
      return jsonError(409, "session_not_ended", "The review pack opens when the session ends.");
    }

    const { data: session } = await admin
      .from("sessions")
      .select("workspaces(plan)")
      .eq("id", sessionId)
      .maybeSingle();
    if (!can(session?.workspaces ?? { plan: "free" }, "review_pack")) {
      return jsonError(403, "not_in_plan", "Review packs are not available for this session.");
    }

    // Review packs outlive a signed URL: sign again on demand.
    const slides = raw.items.filter((item) => item.type === "slide");
    if (slides.some((slide) => !slide.image_url || needsFreshUrl(slide.image_url_expires_at))) {
      await signSessionSlideUrls(sessionId);
      raw = (await load()) ?? raw;
    }

    return Response.json(assemblePacedState(raw), { headers: NO_STORE });
  } catch (error) {
    console.error("Review pack failed:", error instanceof Error ? error.message : error);
    return errors.server();
  }
}

function notYours(): Response {
  return jsonError(401, "not_joined", "This review pack is only for someone who took part.");
}
