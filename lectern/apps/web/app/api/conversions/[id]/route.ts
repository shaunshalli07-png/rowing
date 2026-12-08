import { NO_STORE, errors, isUuid } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { CONVERSION_COLUMNS, type ConversionJob } from "@/lib/conversions/types";

// Job status for the editor to poll (build plan section 12.4). Row level
// security shows a presenter only the jobs of their own workspaces.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/conversions/[id]">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Conversion");

  const { data: job } = await auth.ctx.supabase
    .from("conversion_jobs")
    .select(CONVERSION_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (!job) return errors.notFound("Conversion");
  return Response.json({ job: job as ConversionJob }, { headers: NO_STORE });
}
