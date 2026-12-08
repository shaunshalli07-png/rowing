import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { currentParticipantId } from "./participant";
import { createAdminClient } from "@/lib/supabase/admin";

export const REVIEW_TOKEN_HEADER = "x-review-token";

// Only the hash of a review link token is stored, so a copy of the database
// does not open anyone's review pack.
export const hashReviewToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

export const newReviewToken = (): string => randomBytes(32).toString("base64url");

// Who is asking for a review pack: the participant cookie for this session,
// or, once that has expired, the token from a review link. Either way the
// answer is one participant of this session, never one chosen by the caller.
export async function reviewParticipantId(
  sessionId: string,
  request: Request,
): Promise<string | null> {
  const fromCookie = await currentParticipantId(sessionId);
  if (fromCookie) return fromCookie;

  const token = request.headers.get(REVIEW_TOKEN_HEADER);
  if (!token || token.length < 20 || token.length > 100) return null;
  const { data } = await createAdminClient()
    .from("participants")
    .select("id")
    .eq("session_id", sessionId)
    .eq("review_token_hash", hashReviewToken(token))
    .maybeSingle();
  return data?.id ?? null;
}
