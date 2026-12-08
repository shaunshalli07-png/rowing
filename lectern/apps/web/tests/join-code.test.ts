import { describe, expect, it } from "vitest";
import { normaliseJoinCode } from "@/lib/join-code";

describe("normaliseJoinCode", () => {
  it("accepts a 6 digit code and ignores spacing", () => {
    expect(normaliseJoinCode("123456")).toBe("123456");
    expect(normaliseJoinCode(" 123 456 ")).toBe("123456");
    expect(normaliseJoinCode("123-456")).toBe("123456");
  });

  it("rejects anything else", () => {
    expect(normaliseJoinCode("12345")).toBeNull();
    expect(normaliseJoinCode("1234567")).toBeNull();
    expect(normaliseJoinCode("012345")).toBeNull();
    expect(normaliseJoinCode("12a456")).toBeNull();
    expect(normaliseJoinCode("")).toBeNull();
  });
});
