import { z } from "zod";
import { NO_STORE, databaseError, errors, isUuid, readJson } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { broadcastVersion } from "@/lib/session/broadcast";
import { loadPresenterState } from "@/lib/session/presenter-state";
import { PRESENTER_ACTIONS } from "@/lib/session/types";
import { createAdminClient } from "@/lib/supabase/admin";

const bodySchema = z.object({
  action: z.enum(PRESENTER_ACTIONS),
  expected_version: z.number().int().min(0),
  position: z.number().int().min(0).optional(),
});

// Presenter actions (build plan section 5.4). One database function checks
// ownership and the version, applies the change and bumps state_version.
// A stale request changes nothing and gets the current state back.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/sessions/[id]/actions">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return errors.notFound("Session");

  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;
  const { supabase } = auth.ctx;

  const { data, error } = await supabase.rpc("session_apply_action", {
    p_session_id: id,
    p_action: body.data.action,
    p_expected_version: body.data.expected_version,
    p_position: body.data.position,
  });
  if (error) return databaseError(error, "Session");

  const outcome = data as { stale: boolean; v: number; changed?: boolean };
  if (!outcome.stale && outcome.changed) {
    await broadcastVersion(id, outcome.v);
    if (body.data.action === "start") await recordSessionStarted(id);
  }

  const state = await loadPresenterState(supabase, id);
  if (!state) return errors.notFound("Session");
  return Response.json({ stale: outcome.stale, state }, { headers: NO_STORE });
}

// Metering hook (build plan section 13).
async function recordSessionStarted(sessionId: string): Promise<void> {
  const admin = createAdminClient();
  const { data: session } = await admin
    .from("sessions")
    .select("workspace_id")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session) return;
  const { error } = await admin.from("usage_events").insert({
    workspace_id: session.workspace_id,
    kind: "session_started",
    meta: { session_id: sessionId },
  });
  if (error) console.error("Recording session_started failed:", error.message);
}
