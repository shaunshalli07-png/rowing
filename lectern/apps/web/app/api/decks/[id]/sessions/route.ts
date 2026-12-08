import { databaseError, errors, isUuid } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { withUniqueJoinCode } from "@/lib/session/join-code";
import { signSessionSlideUrls } from "@/lib/session/urls";

const UNIQUE_VIOLATION = "23505";

// Create a session: snapshot the deck's items, allocate a join code that no
// other running session uses, and sign the slide URLs in one batch.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/decks/[id]/sessions">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id: deckId } = await ctx.params;
  if (!isUuid(deckId)) return errors.notFound("Deck");
  const { supabase } = auth.ctx;

  const created = await withUniqueJoinCode(async (code) => {
    const { data, error } = await supabase.rpc("create_session", {
      p_deck_id: deckId,
      p_join_code: code,
    });
    if (error) return { ok: false, collision: error.code === UNIQUE_VIOLATION, error };
    return { ok: true, value: data };
  });
  if (!created.ok) {
    if (created.collision) {
      console.error("No free join code after repeated attempts.");
      return errors.server();
    }
    return databaseError(created.error as { code?: string; message: string }, "Deck");
  }

  const session = created.value;
  try {
    await signSessionSlideUrls(session.id);
  } catch (error) {
    // Not fatal: URLs are signed again on demand when state is first read.
    console.error(error instanceof Error ? error.message : error);
  }

  return Response.json(
    { session: { id: session.id, join_code: session.join_code } },
    { status: 201 },
  );
}
