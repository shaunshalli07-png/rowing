import { randomUUID } from "node:crypto";
import { z } from "zod";
import { MAX_SLIDE_FILE_MB, can, limit, slideFileKind } from "@lectern/shared";
import { NO_STORE, errors, isUuid, jsonError, readJson } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { deckForUpload } from "@/lib/conversions/deck";
import { slideFileProblem } from "@/lib/conversions/messages";
import { originalPath } from "@/lib/conversions/paths";
import { createAdminClient } from "@/lib/supabase/admin";

const bodySchema = z.object({
  filename: z.string().min(1).max(300),
  size_bytes: z.number().int().nonnegative(),
});

// Returns a signed URL the browser uses to send one original file straight
// to the private `originals` bucket (build plan section 4, flow 1). The URL
// allows one upload to one path that the server chose. Nothing is converted
// until the presenter then creates a job for that path.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/decks/[id]/uploads">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id: deckId } = await ctx.params;
  if (!isUuid(deckId)) return errors.notFound("Deck");

  const found = await deckForUpload(auth.ctx.supabase, deckId);
  if (!found.ok) return found.response;
  const { deck } = found;
  if (!can(deck.workspaces, "slide_import")) {
    return jsonError(403, "not_in_plan", "Slide upload is not part of your plan.");
  }

  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;
  const maxMb = Math.min(MAX_SLIDE_FILE_MB, limit(deck.workspaces, "max_upload_mb"));
  const problem = slideFileProblem(body.data.filename, body.data.size_bytes, maxMb);
  if (problem) {
    return jsonError(problem.code === "file_too_large" ? 413 : 415, problem.code, problem.message);
  }
  const kind = slideFileKind(body.data.filename);
  if (!kind) return errors.invalidBody();

  const path = originalPath(deck.workspace_id, deck.id, randomUUID(), kind);
  const { data, error } = await createAdminClient()
    .storage.from("originals")
    .createSignedUploadUrl(path);
  if (error || !data) {
    console.error("Creating a signed upload URL failed:", error?.message);
    return errors.server();
  }
  return Response.json(
    { path, signed_url: data.signedUrl, max_bytes: maxMb * 1024 * 1024 },
    { status: 201, headers: NO_STORE },
  );
}
