import "server-only";
import { createHmac } from "node:crypto";
import { serverEnv } from "@/lib/env";
import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;
export type RateRule = { limit: number; windowSeconds: number };

// Build plan section 7, item 10. A lecture theatre can put hundreds of people
// behind one IP address, so nothing here limits joins or answers by IP. Only
// wrong join codes are counted by IP. Answers are counted by participant.
export const RATE_RULES = {
  failedJoins: { limit: 30, windowSeconds: 60 },
  responses: { limit: 20, windowSeconds: 60 },
} as const satisfies Record<string, RateRule>;

// The caller's address as the hosting platform reports it. On Vercel these
// headers are set by the platform and cannot be forged by the client.
function clientIp(request: Request): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

// A rate limit key for the caller's network. The address is hashed with a
// server secret, so no IP address is stored (build plan section 18.3).
export function networkKey(prefix: string, request: Request): string {
  const digest = createHmac("sha256", serverEnv().PARTICIPANT_TOKEN_SECRET)
    .update(clientIp(request))
    .digest("hex")
    .slice(0, 32);
  return `${prefix}:${digest}`;
}

// Counts one event. Returns false when the key is now over its limit.
// If the counter cannot be reached the event is allowed: a fault in rate
// limiting must not stop a lecture.
export async function countAndCheck(admin: Admin, key: string, rule: RateRule): Promise<boolean> {
  const { data, error } = await admin.rpc("rate_limit_hit", {
    p_key: key,
    p_window_seconds: rule.windowSeconds,
  });
  if (error) {
    console.error("Rate limit count failed:", error.message);
    return true;
  }
  return data <= rule.limit;
}

// True when the key has already used up its limit, without counting an event.
export async function isOverLimit(admin: Admin, key: string, rule: RateRule): Promise<boolean> {
  const { data, error } = await admin.rpc("rate_limit_count", {
    p_key: key,
    p_window_seconds: rule.windowSeconds,
  });
  if (error) {
    console.error("Rate limit check failed:", error.message);
    return false;
  }
  return data >= rule.limit;
}
