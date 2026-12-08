import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/lib/env-schema";

const complete = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  SUPABASE_SECRET_KEY: "sb_secret_x",
  PARTICIPANT_TOKEN_SECRET: "x".repeat(32),
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
};

describe("parseServerEnv", () => {
  it("accepts a complete environment", () => {
    expect(parseServerEnv(complete)).toEqual(complete);
  });

  it("names every missing variable", () => {
    expect(() => parseServerEnv({})).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, PARTICIPANT_TOKEN_SECRET, NEXT_PUBLIC_APP_URL/,
    );
  });

  it("rejects a short participant token secret without printing it", () => {
    const attempt = () => parseServerEnv({ ...complete, PARTICIPANT_TOKEN_SECRET: "too-short" });
    expect(attempt).toThrow(/PARTICIPANT_TOKEN_SECRET/);
    expect(attempt).not.toThrow(/too-short/);
  });
});
