import { z } from "zod";
import { can } from "@lectern/shared";
import { databaseError, errors, isUuid, jsonError, readJson } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { withUniqueJoinCode } from "@/lib/session/join-code";
import { signSessionSlideUrls } from "@/lib/session/urls";

const UNIQUE_VIOLATION = "23505";

// All optional: with an empty body the session is presenter-paced and takes
// its identity mode from the deck.
const bodySchema = z.object({
  mode: z.enum(["presenter_paced", "student_paced"]).optional(),
  identity_mode: z.enum(["anonymous", "named"]).optional(),
  instant_feedback: z.boolean().optional(),
});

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

  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;
  const { mode = "presenter_paced", identity_mode, instant_feedback = false } = body.data;

  if (mode === "student_paced") {
    const { data: deck } = await supabase
      .from("decks")
      .select("id, workspaces(plan)")
      .eq("id", deckId)
      .maybeSingle();
    if (!deck) return errors.notFound("Deck");
    if (!can(deck.workspaces, "student_paced_mode")) {
      return jsonError(403, "not_in_plan", "Self-paced sessions are not part of your plan.");
    }
  }

  const created = await withUniqueJoinCode(async (code) => {
    const { data, error } = await supabase.rpc("create_session", {
      p_deck_id: deckId,
      p_join_code: code,
      p_mode: mode,
      // The generated type omits null, but the function takes it to mean
      // "use the deck's default".
      p_identity_mode: (identity_mode ?? null) as string,
      p_instant_feedback: instant_feedback,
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
