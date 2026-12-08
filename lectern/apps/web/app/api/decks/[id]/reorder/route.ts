import { z } from "zod";
import { MAX_ITEMS_PER_DECK } from "@lectern/shared";
import { databaseError, errors, isUuid, readJson } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";

const bodySchema = z.object({ item_ids: z.array(z.uuid()).max(MAX_ITEMS_PER_DECK) });

// Reorder a deck. The body is the full ordered list of item ids, applied in
// one transaction by deck_reorder_items.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/decks/[id]/reorder">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id: deckId } = await ctx.params;
  if (!isUuid(deckId)) return errors.notFound("Deck");

  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;

  const { error } = await auth.ctx.supabase.rpc("deck_reorder_items", {
    p_deck_id: deckId,
    p_item_ids: body.data.item_ids,
  });
  if (error) return databaseError(error, "Deck");
  return Response.json({ ok: true });
}
