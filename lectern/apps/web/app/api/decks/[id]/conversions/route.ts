import { z } from "zod";
import { MAX_ITEMS_PER_DECK, MAX_SLIDE_FILE_MB, can, limit, slideFileKind } from "@lectern/shared";
import { NO_STORE, errors, isUuid, jsonError, readJson } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { deckForUpload } from "@/lib/conversions/deck";
import { kindOfOriginalPath } from "@/lib/conversions/paths";
import {
  CONVERSION_COLUMNS,
  MAX_ACTIVE_CONVERSIONS_PER_DECK,
  type ConversionJob,
} from "@/lib/conversions/types";
import { createAdminClient } from "@/lib/supabase/admin";

const bodySchema = z.object({
  path: z.string().min(1).max(300),
  original_name: z.string().trim().min(1).max(300),
  insert_at_position: z.number().int().min(0).max(MAX_ITEMS_PER_DECK),
});

// Queues an uploaded original for conversion into slides at a position.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/decks/[id]/conversions">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id: deckId } = await ctx.params;
  if (!isUuid(deckId)) return errors.notFound("Deck");
  const { supabase, user } = auth.ctx;

  const found = await deckForUpload(supabase, deckId);
  if (!found.ok) return found.response;
  const { deck } = found;
  if (!can(deck.workspaces, "slide_import")) {
    return jsonError(403, "not_in_plan", "Slide upload is not part of your plan.");
  }

  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;
  const { path, original_name, insert_at_position } = body.data;

  // Only a path this server issued for this deck, and a name of the same kind.
  const kind = kindOfOriginalPath(path, deck.workspace_id, deck.id);
  if (!kind || slideFileKind(original_name) !== kind) {
    return errors.invalidBody("That upload does not belong to this deck.");
  }

  // The file must really be there, and within the size limit. The bucket
  // enforces its own limit as well.
  const admin = createAdminClient();
  const { data: object, error: infoError } = await admin.storage.from("originals").info(path);
  if (infoError || !object) {
    return jsonError(409, "upload_missing", "The file did not finish uploading. Try again.");
  }
  const maxMb = Math.min(MAX_SLIDE_FILE_MB, limit(deck.workspaces, "max_upload_mb"));
  const size = object.size ?? 0;
  if (size <= 0 || size > maxMb * 1024 * 1024) {
    await admin.storage.from("originals").remove([path]);
    return jsonError(413, "file_too_large", `Files can be up to ${maxMb} MB.`);
  }

  const { data: jobs, error: jobsError } = await supabase
    .from("conversion_jobs")
    .select("id, status, original_path")
    .eq("deck_id", deck.id)
    .or(`status.in.(queued,processing),original_path.eq.${path}`);
  if (jobsError) {
    console.error("Reading conversion jobs failed:", jobsError.message);
    return errors.server();
  }
  if (jobs.some((job) => job.original_path === path)) {
    return jsonError(409, "already_queued", "This file is already being converted.");
  }
  if (jobs.length >= MAX_ACTIVE_CONVERSIONS_PER_DECK) {
    return jsonError(
      409,
      "too_many_conversions",
      "Wait for the files that are converting to finish, then upload the next one.",
    );
  }

  // Inserted as the presenter: row level security checks workspace membership
  // and that the deck belongs to the workspace.
  const { data: job, error } = await supabase
    .from("conversion_jobs")
    .insert({
      deck_id: deck.id,
      workspace_id: deck.workspace_id,
      created_by: user.id,
      original_path: path,
      original_name,
      mime: object.contentType ?? null,
      size_bytes: size,
      insert_at_position,
    })
    .select(CONVERSION_COLUMNS)
    .single();
  if (error) {
    console.error("Creating a conversion job failed:", error.message);
    return errors.server();
  }
  return Response.json({ job: job as ConversionJob }, { status: 201, headers: NO_STORE });
}
