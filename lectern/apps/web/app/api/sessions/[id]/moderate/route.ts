import { z } from "zod";
import { LIMITS } from "@lectern/shared";
import { NO_STORE, databaseError, errors, isUuid, readJson } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { broadcastVersion } from "@/lib/session/broadcast";

const bodySchema = z
  .object({
    session_item_id: z.uuid(),
    hidden: z.boolean(),
    response_id: z.uuid().optional(),
    word: z.string().trim().min(1).max(LIMITS.wordCloudEntryMax).optional(),
  })
  .refine((body) => (body.response_id === undefined) !== (body.word === undefined), {
    message: "Name one free text answer or one word.",
  });

// Hide or show one free text answer or one word cloud word. The version
// moves on and is broadcast, so the projector and every phone drop the entry
// on their next fetch.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/sessions/[id]/moderate">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Session");
  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;

  const { data: version, error } = await auth.ctx.supabase.rpc("moderate_entry", {
    p_session_id: id,
    p_session_item_id: body.data.session_item_id,
    p_hidden: body.data.hidden,
    p_response_id: body.data.response_id,
    p_word: body.data.word,
  });
  if (error) return databaseError(error, "Entry");

  await broadcastVersion(id, version);
  return Response.json({ v: version }, { headers: NO_STORE });
}
