import { z } from "zod";
import { LIMITS, validateItem, type ItemType, type Json } from "@lectern/shared";
import { databaseError, errors, isUuid, jsonError, readJson } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";

const text = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .transform((value) => (value === null || value.trim() === "" ? null : value));

const patchSchema = z.object({
  content: z.unknown().optional(),
  answer_key: z.unknown().optional(),
  settings: z.unknown().optional(),
  extracted_text: text(LIMITS.extractedTextMax).optional(),
  speaker_notes: text(LIMITS.speakerNotesMax).optional(),
});

// Edit an item's content, answer key, settings, alt text or notes. The
// merged item must be valid for its type, otherwise nothing is saved.
export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/items/[id]">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Item");

  const body = await readJson(request, patchSchema);
  if (!body.ok) return body.response;
  const { supabase } = auth.ctx;

  const { data: existing } = await supabase
    .from("items")
    .select("id, type, content, answer_key, settings")
    .eq("id", id)
    .maybeSingle();
  if (!existing) return errors.notFound("Item");

  const validation = validateItem({
    type: existing.type as ItemType,
    content: body.data.content !== undefined ? body.data.content : existing.content,
    answer_key: "answer_key" in body.data ? body.data.answer_key : existing.answer_key,
    settings: body.data.settings !== undefined ? body.data.settings : existing.settings,
  });
  if (!validation.ok) {
    return jsonError(422, "invalid_item", "This item is not valid, so it was not saved.", {
      issues: validation.issues,
    });
  }

  const { data: item, error } = await supabase
    .from("items")
    .update({
      content: validation.item.content as NonNullable<Json>,
      answer_key: validation.item.answer_key as Json | null,
      settings: validation.item.settings as NonNullable<Json>,
      ...(body.data.extracted_text !== undefined
        ? { extracted_text: body.data.extracted_text }
        : {}),
      ...(body.data.speaker_notes !== undefined ? { speaker_notes: body.data.speaker_notes } : {}),
    })
    .eq("id", id)
    .select("id, deck_id, content, answer_key, settings, extracted_text, speaker_notes")
    .maybeSingle();
  if (error) return databaseError(error, "Item");
  if (!item) return errors.notFound("Item");

  // Editing an item counts as editing the deck.
  await supabase
    .from("decks")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", item.deck_id);

  return Response.json({ item });
}

// Delete an item and close the gap in positions, in one transaction.
// Slide image files are kept: past sessions may still show them.
export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/items/[id]">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Item");

  const { error } = await auth.ctx.supabase.rpc("deck_delete_item", { p_item_id: id });
  if (error) return databaseError(error, "Item");
  return Response.json({ ok: true });
}
