import { errors, isUuid } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";

// Deletes a session and all participant data recorded in it: participants,
// responses and flags (build plan section 18.3). This cannot be undone.
export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/sessions/[id]">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Session");

  const { data: deleted, error } = await auth.ctx.supabase.rpc("delete_session", {
    p_session_id: id,
  });
  if (error) {
    console.error("Deleting a session failed:", error.message);
    return errors.server();
  }
  if (!deleted) return errors.notFound("Session");
  return new Response(null, { status: 204 });
}
