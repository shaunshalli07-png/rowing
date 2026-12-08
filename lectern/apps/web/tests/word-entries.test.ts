import { describe, expect, it } from "vitest";
import { validateResponse } from "@/lib/session/response-validation";
import { containsProfanity, normaliseEntries, normaliseEntry } from "@/lib/session/word-entries";

describe("normaliseEntry", () => {
  it("trims, collapses spaces and lower cases", () => {
    expect(normaliseEntry("  Krebs   Cycle\t")).toBe("krebs cycle");
    expect(normaliseEntry("ＡＴＰ")).toBe("atp");
  });

  it("drops blanks and repeats from one participant's entries", () => {
    expect(normaliseEntries(["ATP", " atp ", "", "  ", "Glucose"])).toEqual(["atp", "glucose"]);
  });
});

describe("containsProfanity", () => {
  it("catches whole words, with the usual letter swaps", () => {
    for (const entry of ["shit", "Total SHIT", "sh1t", "$hit", "f.u.c.k off... fuck"]) {
      expect(containsProfanity(entry), entry).toBe(true);
    }
  });

  it("leaves innocent words alone", () => {
    for (const entry of ["class", "Scunthorpe", "assessment", "cockpit", "dickens", "analysis"]) {
      expect(containsProfanity(entry), entry).toBe(false);
    }
  });
});

describe("word cloud responses", () => {
  const item = (settings: object) => ({
    type: "word_cloud" as const,
    content: { prompt: "One word" },
    answer_key: null,
    settings,
  });

  it("stores entries normalised and without repeats", () => {
    const check = validateResponse(item({ max_entries: 3 }), {
      entries: [" Mitochondria ", "mitochondria", "ATP"],
    });
    expect(check).toEqual({
      ok: true,
      payload: { entries: ["mitochondria", "atp"] },
      is_correct: null,
    });
  });

  it("enforces the limit for each participant", () => {
    const check = validateResponse(item({ max_entries: 2 }), { entries: ["a", "b", "c"] });
    expect(check).toMatchObject({ ok: false, code: "invalid_payload" });
    expect(validateResponse(item({ max_entries: 1 }), { entries: ["a", "A"] }).ok).toBe(true);
    // The default is three.
    expect(validateResponse(item({}), { entries: ["a", "b", "c"] }).ok).toBe(true);
    expect(validateResponse(item({}), { entries: ["a", "b", "c", "d"] }).ok).toBe(false);
  });

  it("applies the profanity filter only when the question turns it on", () => {
    const rude = { entries: ["shit"] };
    expect(validateResponse(item({ profanity_filter: false }), rude).ok).toBe(true);
    expect(validateResponse(item({ profanity_filter: true }), rude)).toMatchObject({
      ok: false,
      code: "entry_not_allowed",
    });
    expect(validateResponse(item({ profanity_filter: true }), { entries: ["class"] }).ok).toBe(
      true,
    );
  });

  it("rejects entries that are too long or empty", () => {
    expect(validateResponse(item({}), { entries: ["x".repeat(26)] }).ok).toBe(false);
    expect(validateResponse(item({}), { entries: ["   "] }).ok).toBe(false);
    expect(validateResponse(item({}), { entries: [] }).ok).toBe(false);
  });
});
