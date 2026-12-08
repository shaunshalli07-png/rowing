import { z } from "zod";
import { deckSettingsSchema, type Json } from "@lectern/shared";
import { errors, isUuid, readJson } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";

const patchSchema = z
  .object({
    title: z.string().trim().min(1, "Give the deck a title.").max(200).optional(),
    settings: deckSettingsSchema.optional(),
  })
  .refine((body) => body.title !== undefined || body.settings !== undefined, {
    message: "Nothing to update.",
  });

// Rename a deck or update its settings.
export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/decks/[id]">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Deck");

  const body = await readJson(request, patchSchema);
  if (!body.ok) return body.response;

  const { data: deck, error } = await auth.ctx.supabase
    .from("decks")
    .update({
      ...(body.data.title !== undefined ? { title: body.data.title } : {}),
      ...(body.data.settings !== undefined
        ? { settings: body.data.settings as NonNullable<Json> }
        : {}),
    })
    .eq("id", id)
    .is("archived_at", null)
    .select("id, title, settings")
    .maybeSingle();
  if (error) {
    console.error("Updating a deck failed:", error.message);
    return errors.server();
  }
  if (!deck) return errors.notFound("Deck");
  return Response.json({ deck });
}

// Archive a deck. Past sessions keep their own snapshot of the items.
export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/decks/[id]">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Deck");

  const { data: deck, error } = await auth.ctx.supabase
    .from("decks")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id)
    .is("archived_at", null)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Archiving a deck failed:", error.message);
    return errors.server();
  }
  if (!deck) return errors.notFound("Deck");
  return Response.json({ ok: true });
}
