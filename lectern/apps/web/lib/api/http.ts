import "server-only";
import { z } from "zod";

// Every API error has the shape { error: { code, message } } (build plan section 9).
export function jsonError(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
): Response {
  return Response.json({ error: { code, message, ...extra } }, { status });
}

// 429 with a Retry-After header, for the rate limits in lib/rate-limit.ts.
export function tooManyRequests(
  code: string,
  message: string,
  retryAfterSeconds: number,
): Response {
  return Response.json(
    { error: { code, message } },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
  );
}

export const errors = {
  unauthorised: () => jsonError(401, "unauthorised", "Sign in to continue."),
  forbiddenOrigin: () => jsonError(403, "forbidden_origin", "This request came from another site."),
  notFound: (what: string) => jsonError(404, "not_found", `${what} not found.`),
  invalidBody: (message = "The request was not valid.") =>
    jsonError(400, "invalid_request", message),
  server: () => jsonError(500, "server_error", "Something went wrong. Try again."),
};

// Cookie authenticated writes must come from our own pages. SameSite cookies
// already stop most cross-site requests. This is the second check.
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // Not a browser cross-origin request.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function readJson<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<{ ok: true; data: z.infer<T> } | { ok: false; response: Response }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false, response: errors.invalidBody("The request body must be JSON.") };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path.length ? `${first.path.join(".")}: ` : "";
    return { ok: false, response: errors.invalidBody(`${where}${first?.message ?? "Invalid."}`) };
  }
  return { ok: true, data: parsed.data };
}

const uuid = z.uuid();
export function isUuid(value: string): boolean {
  return uuid.safeParse(value).success;
}

// Maps errors raised by the deck editing database functions to responses.
export function databaseError(error: { code?: string; message: string }, what: string): Response {
  if (error.message.includes("deck_not_found") || error.message.includes("item_not_found")) {
    return errors.notFound(what);
  }
  if (error.message.includes("deck_full")) {
    return jsonError(409, "deck_full", "This deck has reached the limit of 300 items.");
  }
  if (error.message.includes("order_mismatch")) {
    return jsonError(
      409,
      "order_mismatch",
      "The deck changed somewhere else. Reload the page and try again.",
    );
  }
  if (error.message.includes("session_not_found")) return errors.notFound(what);
  if (error.message.includes("deck_empty")) {
    return jsonError(409, "deck_empty", "Add at least one slide or question before presenting.");
  }
  if (error.message.includes("session_ended")) {
    return jsonError(409, "session_ended", "This session has ended.");
  }
  if (error.message.includes("invalid_action") || error.message.includes("unknown_action")) {
    return jsonError(409, "invalid_action", "That is not possible right now.");
  }
  console.error(`Database error (${what}):`, error.code, error.message);
  return errors.server();
}

export const NO_STORE = { "Cache-Control": "no-store" } as const;
