import { z } from "zod";
import type { ItemType, Json } from "@lectern/shared";
import { errors, isUuid, jsonError, readJson } from "@/lib/api/http";
import { currentParticipantId } from "@/lib/session/participant";
import { SUBMIT_FAILURES, validateResponse } from "@/lib/session/response-validation";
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
  const { data: item } = await admin
    .from("session_items")
    .select("id, type, content, answer_key, settings")
    .eq("id", body.data.session_item_id)
    .eq("session_id", sessionId)
    .maybeSingle();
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

  return Response.json({ ok: true, payload: check.payload });
}

function failure(code: string): Response {
  const known = SUBMIT_FAILURES[code];
  return known ? jsonError(known.status, code, known.message) : errors.server();
}
