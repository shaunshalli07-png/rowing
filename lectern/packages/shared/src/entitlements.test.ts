import { describe, expect, it } from "vitest";
import { can, limit, PLANS } from "./entitlements";

describe("entitlements", () => {
  it("the free plan has the generous limits from the build plan", () => {
    const free = { plan: "free" };
    expect(limit(free, "max_participants_per_session")).toBe(500);
    expect(limit(free, "max_decks")).toBe(100);
    expect(limit(free, "max_upload_mb")).toBe(60);
  });

  it("every feature is on for the free plan", () => {
    for (const feature of Object.keys(PLANS.free.features)) {
      expect(can({ plan: "free" }, feature as keyof typeof PLANS.free.features)).toBe(true);
    }
  });

  it("an unknown plan falls back to free and ignores prototype keys", () => {
    expect(limit({ plan: "mystery" }, "max_decks")).toBe(100);
    expect(can({ plan: "constructor" }, "csv_export")).toBe(true);
  });
});
