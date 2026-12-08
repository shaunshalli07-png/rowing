import { can } from "@lectern/shared";
import { errors, isUuid, jsonError } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { responsesCsv, type ExportRow } from "@/lib/session/csv";

// CSV export: one row for each response. UTF-8 with a byte order mark, so
// Excel opens it with accented and non-Latin characters intact.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/sessions/[id]/export.csv">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Session");
  const { supabase } = auth.ctx;

  const { data: session } = await supabase
    .from("sessions")
    .select("id, workspaces(plan)")
    .eq("id", id)
    .maybeSingle();
  if (!session) return errors.notFound("Session");
  if (!can(session.workspaces ?? { plan: "free" }, "csv_export")) {
    return jsonError(403, "not_in_plan", "CSV export is not part of your plan.");
  }

  const { data, error } = await supabase.rpc("session_export", { p_session_id: id });
  if (error) {
    console.error("Loading the export failed:", error.message);
    return errors.server();
  }
  const { title, rows } = data as { title: string | null; rows: ExportRow[] };

  // Keep the file name to plain characters. The title is the presenter's own.
  const name =
    (title ?? "session").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "session";
  return new Response(responsesCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name.slice(0, 60)}-responses.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
