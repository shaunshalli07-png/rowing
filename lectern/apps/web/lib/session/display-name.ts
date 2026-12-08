// Decides what name, if any, is stored for a new participant.
// Anonymous sessions store no name, whatever the request sent (build plan
// section 18.3). Named sessions need one of 1 to 40 characters after trimming.
export function displayNameFor(
  identityMode: string,
  input: string | undefined,
): { ok: true; value: string | null } | { ok: false } {
  if (identityMode !== "named") return { ok: true, value: null };
  const name = input?.trim() ?? "";
  if (name.length < 1 || name.length > 40) return { ok: false };
  return { ok: true, value: name };
}
