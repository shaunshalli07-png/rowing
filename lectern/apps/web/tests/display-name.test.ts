import { describe, expect, it } from "vitest";
import { displayNameFor } from "@/lib/session/display-name";

describe("displayNameFor", () => {
  it("stores no name in an anonymous session, even when one is sent", () => {
    expect(displayNameFor("anonymous", undefined)).toEqual({ ok: true, value: null });
    expect(displayNameFor("anonymous", "Amara")).toEqual({ ok: true, value: null });
  });

  it("needs a name in a named session", () => {
    expect(displayNameFor("named", undefined)).toEqual({ ok: false });
    expect(displayNameFor("named", "   ")).toEqual({ ok: false });
  });

  it("trims the name and accepts 1 to 40 characters", () => {
    expect(displayNameFor("named", "  Amara  ")).toEqual({ ok: true, value: "Amara" });
    expect(displayNameFor("named", "a")).toEqual({ ok: true, value: "a" });
    expect(displayNameFor("named", "a".repeat(40))).toEqual({ ok: true, value: "a".repeat(40) });
    expect(displayNameFor("named", "a".repeat(41))).toEqual({ ok: false });
  });
});
