import { randomUUID } from "node:crypto";
import { MAX_IMAGE_UPLOAD_MB, can, limit } from "@lectern/shared";
import { databaseError, errors, isUuid, jsonError } from "@/lib/api/http";
import { presenter } from "@/lib/api/presenter";
import { toEditorItems } from "@/lib/decks/load";
import { detectImageType } from "@/lib/slides/image-type";
import { processSlideImage } from "@/lib/slides/process-image";
import { createAdminClient } from "@/lib/supabase/admin";

// Upload one image (PNG, JPEG or WebP) as a slide item at a position
// (build plan section 12.4). Multipart form fields: `file`, `position`.
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/decks/[id]/slides">,
): Promise<Response> {
  const auth = await presenter(request);
  if (!auth.ok) return auth.response;
  const { id: deckId } = await ctx.params;
  if (!isUuid(deckId)) return errors.notFound("Deck");
  const { supabase } = auth.ctx;

  // Row level security decides whether this presenter can see the deck.
  const { data: deck } = await supabase
    .from("decks")
    .select("id, workspace_id, workspaces(plan)")
    .eq("id", deckId)
    .is("archived_at", null)
    .maybeSingle();
  if (!deck?.workspaces) return errors.notFound("Deck");

  if (!can(deck.workspaces, "slide_import")) {
    return jsonError(403, "not_in_plan", "Slide upload is not part of your plan.");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errors.invalidBody("Send the image as form data.");
  }
  const file = form.get("file");
  const position = Number(form.get("position"));
  if (!(file instanceof File) || !Number.isInteger(position) || position < 0) {
    return errors.invalidBody("Send an image file and a position.");
  }

  const maxMb = Math.min(MAX_IMAGE_UPLOAD_MB, limit(deck.workspaces, "max_upload_mb"));
  if (file.size === 0 || file.size > maxMb * 1024 * 1024) {
    return jsonError(413, "file_too_large", `Images can be up to ${maxMb} MB.`);
  }

  const input = Buffer.from(await file.arrayBuffer());
  if (!detectImageType(input)) {
    return jsonError(
      415,
      "unsupported_file",
      "That file is not a PNG, JPEG or WebP image. Other slide formats are not supported yet.",
    );
  }

  let processed;
  try {
    processed = await processSlideImage(input);
  } catch (error) {
    console.error("Image processing failed:", error instanceof Error ? error.message : error);
    return jsonError(
      422,
      "unreadable_image",
      "That image could not be read. Try exporting it again.",
    );
  }

  // The secret key writes to the private bucket, after the checks above.
  const admin = createAdminClient();
  const base = `${deck.workspace_id}/${deck.id}/img/${randomUUID()}`;
  const imagePath = `${base}.webp`;
  const thumbPath = `${base}.thumb.webp`;
  const bucket = admin.storage.from("slides");
  const options = { contentType: "image/webp", cacheControl: "31536000", upsert: false };
  const uploads = await Promise.all([
    bucket.upload(imagePath, processed.image, options),
    bucket.upload(thumbPath, processed.thumb, options),
  ]);
  const failed = uploads.find((upload) => upload.error);
  if (failed?.error) {
    console.error("Slide upload failed:", failed.error.message);
    await bucket.remove([imagePath, thumbPath]);
    return errors.server();
  }

  const { data: row, error } = await supabase.rpc("deck_insert_item", {
    p_deck_id: deck.id,
    p_position: position,
    p_type: "slide",
    p_content: {},
    p_settings: {},
    p_image_path: imagePath,
    p_thumb_path: thumbPath,
    p_width: processed.width,
    p_height: processed.height,
  });
  if (error) {
    await bucket.remove([imagePath, thumbPath]);
    return databaseError(error, "Deck");
  }

  const [item] = await toEditorItems(supabase, [row]);
  return Response.json({ item }, { status: 201 });
}
