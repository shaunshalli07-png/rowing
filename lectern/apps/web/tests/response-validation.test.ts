import { describe, expect, it } from "vitest";
import { validateResponse, type ResponseItem } from "@/lib/session/response-validation";

const options = [
  { id: "a", text: "A" },
  { id: "b", text: "B" },
  { id: "c", text: "C" },
];
const mcq: ResponseItem = {
  type: "mcq",
  content: { prompt: "Pick", options },
  answer_key: { correct_option_ids: ["a"] },
  settings: {},
};
const multi: ResponseItem = {
  ...mcq,
  type: "multi",
  answer_key: { correct_option_ids: ["a", "b"] },
};

const rejected = (item: ResponseItem, payload: unknown) => {
  const result = validateResponse(item, payload);
  expect(result.ok).toBe(false);
  return result.ok ? "" : result.code;
};

describe("validateResponse: mcq", () => {
  it("accepts one known option and marks it", () => {
    expect(validateResponse(mcq, { option_ids: ["a"] })).toEqual({
      ok: true,
      payload: { option_ids: ["a"] },
      is_correct: true,
    });
    expect(validateResponse(mcq, { option_ids: ["b"] })).toMatchObject({ is_correct: false });
  });

  it("rejects an unknown option id", () => {
    expect(rejected(mcq, { option_ids: ["zzz"] })).toBe("invalid_payload");
  });

  it("rejects none, several, or the wrong shape", () => {
    expect(rejected(mcq, { option_ids: [] })).toBe("invalid_payload");
    expect(rejected(mcq, { option_ids: ["a", "b"] })).toBe("invalid_payload");
    expect(rejected(mcq, { option_id: "a" })).toBe("invalid_payload");
    expect(rejected(mcq, { option_ids: "a" })).toBe("invalid_payload");
    expect(rejected(mcq, null)).toBe("invalid_payload");
    expect(rejected(mcq, "a")).toBe("invalid_payload");
  });

  it("drops extra keys from the stored payload", () => {
    const result = validateResponse(mcq, { option_ids: ["a"], is_correct: true, admin: 1 });
    expect(result.ok && result.payload).toEqual({ option_ids: ["a"] });
  });

  it("leaves correctness null when the question has no answer key", () => {
    const poll = { ...mcq, answer_key: null };
    expect(validateResponse(poll, { option_ids: ["b"] })).toMatchObject({
      ok: true,
      is_correct: null,
    });
  });
});

describe("validateResponse: multi", () => {
  it("is correct only for exactly the right set, in any order", () => {
    expect(validateResponse(multi, { option_ids: ["b", "a"] })).toMatchObject({ is_correct: true });
    expect(validateResponse(multi, { option_ids: ["a"] })).toMatchObject({ is_correct: false });
    expect(validateResponse(multi, { option_ids: ["a", "b", "c"] })).toMatchObject({
      is_correct: false,
    });
  });

  it("rejects repeated or unknown options", () => {
    expect(rejected(multi, { option_ids: ["a", "a"] })).toBe("invalid_payload");
    expect(rejected(multi, { option_ids: ["a", "nope"] })).toBe("invalid_payload");
  });
});

describe("validateResponse: other types", () => {
  it("rating must be a whole number on the scale", () => {
    const rating: ResponseItem = {
      type: "rating",
      content: { prompt: "?", min: 1, max: 5 },
      answer_key: null,
      settings: {},
    };
    expect(validateResponse(rating, { value: 5 })).toMatchObject({ ok: true, is_correct: null });
    expect(rejected(rating, { value: 0 })).toBe("invalid_payload");
    expect(rejected(rating, { value: 6 })).toBe("invalid_payload");
    expect(rejected(rating, { value: 2.5 })).toBe("invalid_payload");
  });

  it("word cloud respects the entry limit of the item", () => {
    const cloud: ResponseItem = {
      type: "word_cloud",
      content: { prompt: "?" },
      answer_key: null,
      settings: { max_entries: 2 },
    };
    expect(validateResponse(cloud, { entries: [" one ", "two"] })).toMatchObject({
      ok: true,
      payload: { entries: ["one", "two"] },
    });
    expect(rejected(cloud, { entries: ["one", "two", "three"] })).toBe("invalid_payload");
    expect(rejected(cloud, { entries: ["x".repeat(26)] })).toBe("invalid_payload");
  });

  it("free text is trimmed and limited to 500 characters", () => {
    const free: ResponseItem = {
      type: "free_text",
      content: { prompt: "?" },
      answer_key: null,
      settings: {},
    };
    expect(validateResponse(free, { text: "  hello  " })).toMatchObject({
      payload: { text: "hello" },
    });
    expect(rejected(free, { text: "x".repeat(501) })).toBe("invalid_payload");
    expect(rejected(free, { text: "   " })).toBe("invalid_payload");
  });

  it("a slide takes no answers", () => {
    const slide: ResponseItem = { type: "slide", content: {}, answer_key: null, settings: {} };
    expect(rejected(slide, { option_ids: ["a"] })).toBe("not_a_question");
  });
});
