import { NO_STORE, errors, isUuid } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import type { ProgressGrid } from "@/lib/session/types";

// The student-paced progress grid: participants by questions. Row level
// security limits it to members of the session's workspace.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/sessions/[id]/progress">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Session");

  const { data, error } = await auth.ctx.supabase.rpc("session_progress", { p_session_id: id });
  if (error) {
    console.error("Loading progress failed:", error.message);
    return errors.server();
  }
  if (!data) return errors.notFound("Session");
  return Response.json(data as ProgressGrid, { headers: NO_STORE });
}
