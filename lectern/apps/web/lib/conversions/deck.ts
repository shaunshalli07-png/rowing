import "server-only";
import { errors } from "@/lib/api/http";
import type { PresenterContext } from "@/lib/api/presenter";

// The deck, if this presenter can see it. Row level security decides.
export async function deckForUpload(supabase: PresenterContext["supabase"], deckId: string) {
  const { data: deck } = await supabase
    .from("decks")
    .select("id, workspace_id, workspaces(plan)")
    .eq("id", deckId)
    .is("archived_at", null)
    .maybeSingle();
  if (!deck?.workspaces) return { ok: false as const, response: errors.notFound("Deck") };
  return { ok: true as const, deck: { ...deck, workspaces: deck.workspaces } };
}
