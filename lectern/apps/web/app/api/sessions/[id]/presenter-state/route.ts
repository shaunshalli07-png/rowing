import { NO_STORE, errors, isUuid } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { loadPresenterState } from "@/lib/session/presenter-state";

// Full state for the console and projector, including answer keys and notes.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/sessions/[id]/presenter-state">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Session");

  const state = await loadPresenterState(auth.ctx.supabase, id);
  if (!state) return errors.notFound("Session");
  return Response.json(state, { headers: NO_STORE });
}
