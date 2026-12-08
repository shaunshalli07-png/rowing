import "server-only";
import type { Json } from "@lectern/shared";
import { createAdminClient } from "@/lib/supabase/admin";

const TTL_SECONDS = 24 * 60 * 60;
const REFRESH_WITHIN_MS = 60 * 60 * 1000;

// True when a cached signed URL is missing or within an hour of expiring.
export function needsFreshUrl(expiresAt: string | null, now: number = Date.now()): boolean {
  return expiresAt === null || new Date(expiresAt).getTime() - now < REFRESH_WITHIN_MS;
}

// Signs every slide image of a session in one batch and caches the URLs on
// session_items (security rule 7.8). The caller must already have checked
// that the request may see this session.
export async function signSessionSlideUrls(sessionId: string): Promise<void> {
  const admin = createAdminClient();
  const { data: slides, error } = await admin
    .from("session_items")
    .select("id, image_path")
    .eq("session_id", sessionId)
    .not("image_path", "is", null);
  if (error) throw new Error(`Loading session slides failed: ${error.message}`);
  if (slides.length === 0) return;

  const paths = slides.map((slide) => slide.image_path as string);
  const signed = await admin.storage.from("slides").createSignedUrls(paths, TTL_SECONDS);
  if (signed.error) throw new Error(`Signing slide URLs failed: ${signed.error.message}`);

  const byPath = new Map(signed.data.map((entry) => [entry.path, entry.signedUrl]));
  const urls: Record<string, string> = {};
  for (const slide of slides) {
    const url = byPath.get(slide.image_path as string);
    if (url) urls[slide.id] = url;
  }

  // A little short of the real expiry, so a cached URL is never served dead.
  const expiresAt = new Date(Date.now() + (TTL_SECONDS - 60) * 1000).toISOString();
  const stored = await admin.rpc("set_session_image_urls", {
    p_session_id: sessionId,
    p_urls: urls as Json,
    p_expires_at: expiresAt,
  });
  if (stored.error) throw new Error(`Storing slide URLs failed: ${stored.error.message}`);
}
