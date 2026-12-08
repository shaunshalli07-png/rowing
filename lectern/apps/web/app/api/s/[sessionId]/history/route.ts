import { NO_STORE, errors, isUuid, jsonError } from "@/lib/api/http";
import { currentParticipantId } from "@/lib/session/participant";
import type { HistorySlide } from "@/lib/session/types";
import { needsFreshUrl, signSessionSlideUrls } from "@/lib/session/urls";
import { createAdminClient } from "@/lib/supabase/admin";

// Scroll back: the slides the presenter has already shown, up to the furthest
// position reached. Never a slide that has not been shown yet, and never a
// question.
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/s/[sessionId]/history">,
): Promise<Response> {
  const { sessionId } = await ctx.params;
  if (!isUuid(sessionId)) return errors.notFound("Session");

  const participantId = await currentParticipantId(sessionId);
  if (!participantId) return notJoined();

  const admin = createAdminClient();
  const [{ data: session }, { data: participant }] = await Promise.all([
    admin
      .from("sessions")
      .select("status, mode, settings, max_position_reached")
      .eq("id", sessionId)
      .maybeSingle(),
    admin
      .from("participants")
      .select("id")
      .eq("id", participantId)
      .eq("session_id", sessionId)
      .maybeSingle(),
  ]);
  if (!session) return errors.notFound("Session");
  if (!participant) return notJoined();

  const settings = session.settings as Record<string, unknown> | null;
  if (
    session.status !== "live" ||
    session.mode !== "presenter_paced" ||
    settings?.allow_scroll_back === false
  ) {
    return Response.json({ slides: [] }, { headers: NO_STORE });
  }

  const load = async () => {
    const { data, error } = await admin
      .from("session_items")
      .select("position, image_url, image_url_expires_at, extracted_text")
      .eq("session_id", sessionId)
      .eq("type", "slide")
      .lte("position", session.max_position_reached)
      .order("position");
    if (error) throw new Error(error.message);
    return data;
  };

  try {
    let rows = await load();
    if (rows.some((row) => !row.image_url || needsFreshUrl(row.image_url_expires_at))) {
      await signSessionSlideUrls(sessionId);
      rows = await load();
    }
    const slides: HistorySlide[] = rows.map((row) => ({
      position: row.position,
      image_url: row.image_url,
      alt_text: row.extracted_text?.trim() || null,
    }));
    return Response.json({ slides }, { headers: NO_STORE });
  } catch (error) {
    console.error("Loading history failed:", error instanceof Error ? error.message : error);
    return errors.server();
  }
}

function notJoined(): Response {
  return jsonError(401, "not_joined", "Join the session to continue.");
}
