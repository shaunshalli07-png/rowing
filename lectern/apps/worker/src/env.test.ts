import { describe, expect, it } from "vitest";
import { parseWorkerEnv } from "./env";

describe("parseWorkerEnv", () => {
  it("accepts a complete environment", () => {
    const env = { SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_SECRET_KEY: "sb_secret_x" };
    expect(parseWorkerEnv(env)).toEqual(env);
  });

  it("names every missing variable", () => {
    expect(() => parseWorkerEnv({})).toThrow(/SUPABASE_URL, SUPABASE_SECRET_KEY/);
  });
});
