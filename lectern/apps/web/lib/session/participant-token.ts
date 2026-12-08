import { SignJWT, jwtVerify } from "jose";

// Participant identity (security rule 7.5): a signed token in an httpOnly,
// SameSite=Lax cookie named p_{sessionId}. HS256, 24 hour expiry.

export const PARTICIPANT_TOKEN_TTL_SECONDS = 24 * 60 * 60;

export const participantCookieName = (sessionId: string) => `p_${sessionId}`;

const key = (secret: string) => new TextEncoder().encode(secret);

export async function signParticipantToken(
  claims: { participantId: string; sessionId: string },
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  return new SignJWT({ participant_id: claims.participantId, session_id: claims.sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(nowSeconds)
    .setExpirationTime(nowSeconds + PARTICIPANT_TOKEN_TTL_SECONDS)
    .sign(key(secret));
}

// Returns the participant id, or null when the token is missing, forged,
// expired or was issued for a different session.
export async function verifyParticipantToken(
  token: string | undefined,
  sessionId: string,
  secret: string,
  now: Date = new Date(),
): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), {
      algorithms: ["HS256"],
      currentDate: now,
    });
    if (payload.session_id !== sessionId) return null;
    return typeof payload.participant_id === "string" ? payload.participant_id : null;
  } catch {
    return null;
  }
}
