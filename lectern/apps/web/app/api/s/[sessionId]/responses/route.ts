import { z } from "zod";
import type { ItemType, Json } from "@lectern/shared";
import { errors, isUuid, jsonError, readJson, tooManyRequests } from "@/lib/api/http";
import { instantFeedback } from "@/lib/session/paced-state";
import { currentParticipantId } from "@/lib/session/participant";
import { SUBMIT_FAILURES, validateResponse } from "@/lib/session/response-validation";
import { RATE_RULES, countAndCheck } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

const bodySchema = z.object({ session_item_id: z.uuid(), payload: z.unknown() });

// Submit or change an answer (security rule 7.6). The payload is validated
// against the item here. The session and item state are checked again inside
// submit_response, in the same transaction as the write.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/s/[sessionId]/responses">,
): Promise<Response> {
  const { sessionId } = await ctx.params;
  if (!isUuid(sessionId)) return errors.notFound("Session");

  const participantId = await currentParticipantId(sessionId);
  if (!participantId) return jsonError(401, "not_joined", "Join the session to answer.");

  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;

  const admin = createAdminClient();
  // Answers are limited for each participant, never by IP address
  // (security rule 7.10).
  const [allowed, { data: item }] = await Promise.all([
    countAndCheck(admin, `resp:${participantId}`, RATE_RULES.responses),
    admin
      .from("session_items")
      .select("id, type, content, answer_key, settings, sessions(mode, settings)")
      .eq("id", body.data.session_item_id)
      .eq("session_id", sessionId)
      .maybeSingle(),
  ]);
  if (!allowed) {
    return tooManyRequests(
      "too_many_answers",
      "You are sending answers too quickly. Wait a moment and try again.",
      RATE_RULES.responses.windowSeconds,
    );
  }
  if (!item) return failure("item_not_in_session");

  const check = validateResponse({ ...item, type: item.type as ItemType }, body.data.payload);
  if (!check.ok) return jsonError(422, check.code, check.message);

  const { data: outcome, error } = await admin.rpc("submit_response", {
    p_session_id: sessionId,
    p_participant_id: participantId,
    p_session_item_id: item.id,
    p_payload: check.payload as Json,
    // The generated type omits null, but the column and function accept it.
    p_is_correct: check.is_correct as boolean,
  });
  if (error) {
    console.error("Saving a response failed:", error.message);
    return errors.server();
  }
  if (outcome !== "ok") return failure(outcome);

  // Instant feedback (security rule 7.4): the key for this one item goes back
  // with the reply to its answer, which submit_response has just made final.
  const session = item.sessions;
  const feedback =
    session?.mode === "student_paced" &&
    instantFeedback(session.settings as Record<string, unknown> | null)
      ? { is_correct: check.is_correct, answer_key: item.answer_key ?? null }
      : null;

  return Response.json({ ok: true, payload: check.payload, ...(feedback ? { feedback } : {}) });
}

function failure(code: string): Response {
  const known = SUBMIT_FAILURES[code];
  return known ? jsonError(known.status, code, known.message) : errors.server();
}
