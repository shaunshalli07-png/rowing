import "server-only";
import { cookies } from "next/headers";
import { serverEnv } from "@/lib/env";
import {
  PARTICIPANT_TOKEN_TTL_SECONDS,
  participantCookieName,
  signParticipantToken,
  verifyParticipantToken,
} from "./participant-token";

// The participant id from this browser's cookie for the session, or null.
export async function currentParticipantId(sessionId: string): Promise<string | null> {
  const store = await cookies();
  const token = store.get(participantCookieName(sessionId))?.value;
  return verifyParticipantToken(token, sessionId, serverEnv().PARTICIPANT_TOKEN_SECRET);
}

export async function setParticipantCookie(
  sessionId: string,
  participantId: string,
): Promise<void> {
  const env = serverEnv();
  const token = await signParticipantToken(
    { participantId, sessionId },
    env.PARTICIPANT_TOKEN_SECRET,
  );
  const store = await cookies();
  store.set(participantCookieName(sessionId), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NEXT_PUBLIC_APP_URL.startsWith("https://"),
    path: "/",
    maxAge: PARTICIPANT_TOKEN_TTL_SECONDS,
  });
}
