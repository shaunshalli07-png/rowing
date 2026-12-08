import { describe, expect, it, vi } from "vitest";
import { generateJoinCode, withUniqueJoinCode } from "@/lib/session/join-code";
import { normaliseJoinCode } from "@/lib/join-code";

describe("generateJoinCode", () => {
  it("is always 6 digits and never starts with 0", () => {
    for (let i = 0; i < 2000; i += 1) {
      const code = generateJoinCode();
      expect(code).toMatch(/^[1-9][0-9]{5}$/);
      expect(normaliseJoinCode(code)).toBe(code);
    }
  });

  it("covers the whole range and nothing outside it", () => {
    expect(generateJoinCode((min) => min)).toBe("100000");
    expect(generateJoinCode((_min, max) => max - 1)).toBe("999999");
  });
});

describe("withUniqueJoinCode", () => {
  const codes = (...list: string[]) => {
    let i = 0;
    return () => list[i++] ?? "999999";
  };

  it("returns the first code that is free", async () => {
    const attempt = vi.fn(async (code: string) => ({ ok: true as const, value: code }));
    const result = await withUniqueJoinCode(attempt, { generate: codes("111111") });
    expect(result).toEqual({ ok: true, value: "111111" });
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("retries with a new code after a collision", async () => {
    const taken = new Set(["111111", "222222"]);
    const attempt = vi.fn(async (code: string) =>
      taken.has(code)
        ? { ok: false as const, collision: true, error: new Error("duplicate") }
        : { ok: true as const, value: code },
    );
    const result = await withUniqueJoinCode(attempt, {
      generate: codes("111111", "222222", "333333"),
    });
    expect(result).toEqual({ ok: true, value: "333333" });
    expect(attempt.mock.calls.map(([code]) => code)).toEqual(["111111", "222222", "333333"]);
  });

  it("stops at once on an error that is not a collision", async () => {
    const error = new Error("deck_not_found");
    const attempt = vi.fn(async () => ({ ok: false as const, collision: false, error }));
    const result = await withUniqueJoinCode(attempt);
    expect(result).toEqual({ ok: false, collision: false, error });
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("gives up after the maximum number of attempts", async () => {
    const attempt = vi.fn(async () => ({
      ok: false as const,
      collision: true,
      error: new Error("duplicate"),
    }));
    const result = await withUniqueJoinCode(attempt, { maxAttempts: 4 });
    expect(result.ok).toBe(false);
    expect(attempt).toHaveBeenCalledTimes(4);
  });
});
