import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import {
  PARTICIPANT_TOKEN_TTL_SECONDS,
  participantCookieName,
  signParticipantToken,
  verifyParticipantToken,
} from "@/lib/session/participant-token";

const secret = "s".repeat(48);
const sessionId = "11111111-1111-4111-8111-111111111111";
const participantId = "22222222-2222-4222-8222-222222222222";
const issued = 1_800_000_000;
const at = (offsetSeconds: number) => new Date((issued + offsetSeconds) * 1000);

describe("participant token", () => {
  it("round trips the participant id for the right session", async () => {
    const token = await signParticipantToken({ participantId, sessionId }, secret, issued);
    expect(await verifyParticipantToken(token, sessionId, secret, at(60))).toBe(participantId);
  });

  it("is rejected for a different session", async () => {
    const token = await signParticipantToken({ participantId, sessionId }, secret, issued);
    const other = "33333333-3333-4333-8333-333333333333";
    expect(await verifyParticipantToken(token, other, secret, at(60))).toBeNull();
  });

  it("expires after 24 hours", async () => {
    const token = await signParticipantToken({ participantId, sessionId }, secret, issued);
    const ttl = PARTICIPANT_TOKEN_TTL_SECONDS;
    expect(ttl).toBe(86_400);
    expect(await verifyParticipantToken(token, sessionId, secret, at(ttl - 60))).toBe(
      participantId,
    );
    expect(await verifyParticipantToken(token, sessionId, secret, at(ttl + 60))).toBeNull();
  });

  it("is rejected when signed with another secret or tampered with", async () => {
    const token = await signParticipantToken({ participantId, sessionId }, secret, issued);
    expect(await verifyParticipantToken(token, sessionId, "x".repeat(48), at(60))).toBeNull();

    const [header, payload, signature] = token.split(".") as [string, string, string];
    const forgedPayload = Buffer.from(
      JSON.stringify({ participant_id: "someone-else", session_id: sessionId, exp: issued + 999 }),
    ).toString("base64url");
    expect(
      await verifyParticipantToken(
        `${header}.${forgedPayload}.${signature}`,
        sessionId,
        secret,
        at(60),
      ),
    ).toBeNull();
    expect(
      await verifyParticipantToken(`${header}.${payload}.`, sessionId, secret, at(60)),
    ).toBeNull();
  });

  it("rejects an unsigned token and one using another algorithm", async () => {
    const none = [
      Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url"),
      Buffer.from(
        JSON.stringify({ participant_id: participantId, session_id: sessionId }),
      ).toString("base64url"),
      "",
    ].join(".");
    expect(await verifyParticipantToken(none, sessionId, secret, at(60))).toBeNull();

    const hs512 = await new SignJWT({ participant_id: participantId, session_id: sessionId })
      .setProtectedHeader({ alg: "HS512" })
      .setExpirationTime(issued + 3600)
      .sign(new TextEncoder().encode(secret.repeat(2)));
    expect(await verifyParticipantToken(hs512, sessionId, secret.repeat(2), at(60))).toBeNull();
  });

  it("rejects a missing or malformed token, and one without a participant id", async () => {
    expect(await verifyParticipantToken(undefined, sessionId, secret)).toBeNull();
    expect(await verifyParticipantToken("", sessionId, secret)).toBeNull();
    expect(await verifyParticipantToken("not.a.token", sessionId, secret)).toBeNull();

    const noParticipant = await new SignJWT({ session_id: sessionId })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime(issued + 3600)
      .sign(new TextEncoder().encode(secret));
    expect(await verifyParticipantToken(noParticipant, sessionId, secret, at(60))).toBeNull();
  });

  it("names the cookie after the session", () => {
    expect(participantCookieName(sessionId)).toBe(`p_${sessionId}`);
  });
});
