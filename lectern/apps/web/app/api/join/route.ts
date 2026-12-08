import { z } from "zod";
import { limit } from "@lectern/shared";
import { errors, jsonError, readJson, tooManyRequests } from "@/lib/api/http";
import { normaliseJoinCode } from "@/lib/join-code";
import { displayNameFor } from "@/lib/session/display-name";
import { currentParticipantId, setParticipantCookie } from "@/lib/session/participant";
import { RATE_RULES, countAndCheck, isOverLimit, networkKey } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

const bodySchema = z.object({
  code: z.string().max(20),
  display_name: z.string().max(200).optional(),
});

// Join a session by code. Creates a participant, or resumes the existing one
// when this browser already holds a valid cookie for the session. No account.
// Participants never reach the database directly: this handler uses the
// secret key after checking the code (security rule 7.1).
export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request, bodySchema);
  if (!body.ok) return body.response;

  const admin = createAdminClient();

  // Guessing codes (security rule 7.10): after 30 wrong codes in a minute
  // from one network, every attempt from it is refused until the minute is
  // up, right or wrong, so guessing cannot continue. Correct codes are never
  // counted, so a full lecture theatre joining from one address is unaffected.
  const guessKey = networkKey("join-fail", request);
  if (await isOverLimit(admin, guessKey, RATE_RULES.failedJoins)) {
    return tooManyRequests(
      "too_many_attempts",
      "Too many wrong codes from this network. Wait a minute and try again.",
      RATE_RULES.failedJoins.windowSeconds,
    );
  }
  const notFound = async () => {
    await countAndCheck(admin, guessKey, RATE_RULES.failedJoins);
    return jsonError(
      404,
      "session_not_found",
      "No session with that code. Check the code and try again.",
    );
  };

  const code = normaliseJoinCode(body.data.code);
  if (!code) return notFound();

  const { data: session } = await admin
    .from("sessions")
    .select("id, workspace_id, identity_mode, workspaces(plan)")
    .eq("join_code", code)
    .neq("status", "ended")
    .maybeSingle();
  if (!session) return notFound();

  // Same device, same session: carry on as the same participant.
  const existingId = await currentParticipantId(session.id);
  if (existingId) {
    const { data: existing } = await admin
      .from("participants")
      .select("id")
      .eq("id", existingId)
      .eq("session_id", session.id)
      .maybeSingle();
    if (existing) {
      await setParticipantCookie(session.id, existing.id);
      return Response.json({ session_id: session.id, code, resumed: true });
    }
  }

  const name = displayNameFor(session.identity_mode, body.data.display_name);
  if (!name.ok) return jsonError(422, "name_required", "Enter your name, up to 40 characters.");
  const displayName = name.value;

  const { count } = await admin
    .from("participants")
    .select("id", { count: "exact", head: true })
    .eq("session_id", session.id);
  const maxParticipants = limit(
    session.workspaces ?? { plan: "free" },
    "max_participants_per_session",
  );
  if ((count ?? 0) >= maxParticipants) {
    return jsonError(409, "session_full", "This session is full. Tell the presenter.");
  }

  const { data: participant, error } = await admin
    .from("participants")
    .insert({ session_id: session.id, display_name: displayName })
    .select("id")
    .single();
  if (error) {
    console.error("Creating a participant failed:", error.message);
    return errors.server();
  }

  const usage = await admin.from("usage_events").insert({
    workspace_id: session.workspace_id,
    kind: "participant_joined",
    meta: { session_id: session.id },
  });
  if (usage.error) console.error("Recording participant_joined failed:", usage.error.message);

  await setParticipantCookie(session.id, participant.id);
  return Response.json({ session_id: session.id, code, resumed: false }, { status: 201 });
}
