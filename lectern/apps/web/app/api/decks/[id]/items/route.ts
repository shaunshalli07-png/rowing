import { randomUUID } from "node:crypto";
import { z } from "zod";
import { defaultQuestion, questionTypeSchema, validateItem, type Json } from "@lectern/shared";
import { databaseError, errors, isUuid, jsonError, readJson } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { loadDeckForEditor, toEditorItems } from "@/lib/decks/load";

const bodySchema = z.object({
  type: questionTypeSchema,
  position: z.number().int().min(0),
  content: z.unknown().optional(),
  answer_key: z.unknown().optional(),
  settings: z.unknown().optional(),
});

// Create a question item at a position. Slides are created by upload.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/decks/[id]/items">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id: deckId } = await ctx.params;
  if (!isUuid(deckId)) return errors.notFound("Deck");

  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;
  const { type, position } = body.data;

  const defaults = defaultQuestion(type, () => randomUUID().slice(0, 8));
  const validation = validateItem({
    type,
    content: body.data.content ?? defaults.content,
    answer_key: body.data.answer_key ?? defaults.answer_key,
    settings: body.data.settings ?? defaults.settings,
  });
  if (!validation.ok) {
    return jsonError(422, "invalid_item", "This question is not valid yet.", {
      issues: validation.issues,
    });
  }

  const { supabase } = auth.ctx;
  const { data: row, error } = await supabase.rpc("deck_insert_item", {
    p_deck_id: deckId,
    p_position: position,
    p_type: type,
    p_content: validation.item.content as Json,
    p_answer_key: (validation.item.answer_key ?? undefined) as Json | undefined,
    p_settings: validation.item.settings as Json,
  });
  if (error) return databaseError(error, "Deck");

  const [item] = await toEditorItems(supabase, [row]);
  return Response.json({ item }, { status: 201 });
}

// The deck's items in order. The editor uses this to resynchronise after a
// failed change.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/decks/[id]/items">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id: deckId } = await ctx.params;
  if (!isUuid(deckId)) return errors.notFound("Deck");

  const data = await loadDeckForEditor(auth.ctx.supabase, deckId);
  if (!data) return errors.notFound("Deck");
  return Response.json({ items: data.items }, { headers: { "Cache-Control": "no-store" } });
}
