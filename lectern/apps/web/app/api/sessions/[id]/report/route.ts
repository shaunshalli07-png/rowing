import { NO_STORE, errors, isUuid } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { loadReport } from "@/lib/session/load-report";

// Report data for one session. Row level security limits it to members of
// the session's workspace.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/sessions/[id]/report">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Session");

  try {
    const loaded = await loadReport(auth.ctx.supabase, id);
    if (!loaded) return errors.notFound("Session");
    return Response.json(loaded, { headers: NO_STORE });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return errors.server();
  }
}
