import { z } from "zod";
import { errors, jsonError, readJson } from "@/lib/api/http";
import { presenter, type PresenterContext } from "@/lib/api/presenter";
import { createAdminClient } from "@/lib/supabase/admin";

const RETENTION_CHOICES = [1, 3, 6, 12, 24, 36] as const;
const patchSchema = z.object({
  retention_months: z
    .number()
    .int()
    .refine((value) => (RETENTION_CHOICES as readonly number[]).includes(value), {
      message: `Choose one of ${RETENTION_CHOICES.join(", ")} months.`,
    }),
});

// The workspace this presenter owns. Each presenter has one (teams are a
// later phase), and only its owner may change or delete it.
async function ownedWorkspace(ctx: PresenterContext) {
  const { data } = await ctx.supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", ctx.user.id)
    .eq("role", "owner")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  return data?.workspace_id ?? null;
}

// Change the data retention period (build plan Phase 8). Row level security
// allows the update only for the workspace owner.
export async function PATCH(request: Request): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const body = await readJson(request, patchSchema);
  if (!body.ok) return body.response;

  const workspaceId = await ownedWorkspace(auth.ctx);
  if (!workspaceId) return errors.notFound("Workspace");

  const { data, error } = await auth.ctx.supabase
    .from("workspaces")
    .update({ retention_months: body.data.retention_months })
    .eq("id", workspaceId)
    .select("retention_months")
    .maybeSingle();
  if (error) {
    console.error("Updating retention failed:", error.message);
    return errors.server();
  }
  if (!data) return errors.notFound("Workspace");
  return Response.json({ retention_months: data.retention_months });
}

const deleteSchema = z.object({ confirm: z.literal("delete everything") });
const CHUNK = 100;

// Delete the workspace, everything in it, and the presenter's account
// (build plan section 18.3). Files first, then rows, then the sign in.
export async function DELETE(request: Request): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const body = await readJson(request, deleteSchema);
  if (!body.ok) {
    return jsonError(400, "confirmation_needed", 'Type "delete everything" to confirm.');
  }

  const workspaceId = await ownedWorkspace(auth.ctx);
  if (!workspaceId) return errors.notFound("Workspace");

  const admin = createAdminClient();
  try {
    const { data: files, error: listError } = await admin.rpc("workspace_storage_files", {
      p_workspace_id: workspaceId,
    });
    if (listError) throw new Error(listError.message);
    for (const bucket of ["slides", "originals"]) {
      const paths = files.filter((file) => file.bucket === bucket).map((file) => file.path);
      for (let at = 0; at < paths.length; at += CHUNK) {
        const { error } = await admin.storage.from(bucket).remove(paths.slice(at, at + CHUNK));
        if (error) throw new Error(error.message);
      }
    }

    // As the presenter, so row level security has the last word on ownership.
    // Decks, items, sessions, participants and answers go by cascade.
    const { data: removed, error: deleteError } = await auth.ctx.supabase
      .from("workspaces")
      .delete()
      .eq("id", workspaceId)
      .select("id");
    if (deleteError) throw new Error(deleteError.message);
    if (!removed || removed.length === 0) return errors.notFound("Workspace");

    const { error: userError } = await admin.auth.admin.deleteUser(auth.ctx.user.id);
    if (userError) throw new Error(userError.message);
    await auth.ctx.supabase.auth.signOut();
  } catch (error) {
    console.error("Deleting a workspace failed:", error instanceof Error ? error.message : error);
    return errors.server();
  }
  return new Response(null, { status: 204 });
}
