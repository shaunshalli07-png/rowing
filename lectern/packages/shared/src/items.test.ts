import { describe, expect, it } from "vitest";
import {
  QUESTION_TYPES,
  choicePayloadSchema,
  deckSettingsSchema,
  defaultQuestion,
  freeTextPayloadSchema,
  mcqPayloadSchema,
  ratingPayloadSchema,
  validateItem,
  wordCloudPayloadSchema,
  type ItemFields,
} from "./items";

const options = [
  { id: "a", text: "Mitochondria" },
  { id: "b", text: "Nucleus" },
  { id: "c", text: "Ribosome" },
];

function issuesOf(fields: ItemFields): string[] {
  const result = validateItem(fields);
  return result.ok ? [] : result.issues.map((issue) => `${issue.path}: ${issue.message}`);
}

function mcq(overrides: Partial<ItemFields> = {}): ItemFields {
  return {
    type: "mcq",
    content: { prompt: "Which organelle makes ATP?", options },
    answer_key: { correct_option_ids: ["a"], explanation: "It is the powerhouse." },
    settings: { allow_change: true },
    ...overrides,
  };
}

describe("mcq and multi", () => {
  it("accepts a complete multiple choice question", () => {
    const result = validateItem(mcq());
    expect(result.ok).toBe(true);
  });

  it("accepts a question with no answer key (a poll)", () => {
    expect(validateItem(mcq({ answer_key: null })).ok).toBe(true);
    expect(validateItem(mcq({ answer_key: undefined })).ok).toBe(true);
  });

  it("rejects a question with one option", () => {
    const fields = mcq({
      content: { prompt: "Only one?", options: [options[0]] },
      answer_key: null,
    });
    expect(issuesOf(fields)).toEqual(["content.options: Add at least 2 options."]);
  });

  it("rejects more than 8 options", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `o${i}`, text: `Option ${i}` }));
    expect(
      issuesOf(mcq({ content: { prompt: "Too many", options: many }, answer_key: null })),
    ).toEqual(["content.options: Use no more than 8 options."]);
  });

  it("rejects an empty prompt and empty option text, after trimming", () => {
    const fields = mcq({
      content: { prompt: "   ", options: [options[0], { id: "b", text: " " }] },
      answer_key: null,
    });
    expect(issuesOf(fields)).toEqual([
      "content.prompt: Enter a question.",
      "content.options.1.text: Option text cannot be empty.",
    ]);
  });

  it("rejects duplicate option ids", () => {
    const duplicated = [options[0], { id: "a", text: "Again" }];
    expect(
      issuesOf(mcq({ content: { prompt: "Dupes", options: duplicated }, answer_key: null })),
    ).toEqual(["content.options: Each option needs its own id."]);
  });

  it("rejects a correct answer that is not one of the options", () => {
    expect(issuesOf(mcq({ answer_key: { correct_option_ids: ["zzz"] } }))).toEqual([
      "answer_key.correct_option_ids: The correct answer must be one of the options.",
    ]);
  });

  it("rejects an answer key with no correct option", () => {
    expect(issuesOf(mcq({ answer_key: { correct_option_ids: [] } }))).toEqual([
      "answer_key.correct_option_ids: Mark at least one correct option.",
    ]);
  });

  it("allows one correct option for mcq and several for multi", () => {
    const two = { correct_option_ids: ["a", "b"] };
    expect(issuesOf(mcq({ answer_key: two }))).toEqual([
      "answer_key.correct_option_ids: Multiple choice has one correct option. Use multiple select for more.",
    ]);
    expect(validateItem(mcq({ type: "multi", answer_key: two })).ok).toBe(true);
  });

  it("trims text, drops unknown keys and fills setting defaults", () => {
    const result = validateItem(
      mcq({
        content: { prompt: "  Trim me  ", options, sneaky: true },
        settings: { unknown: 1 },
      }),
    );
    expect(result.ok && result.item.content).toEqual({ prompt: "Trim me", options });
    expect(result.ok && result.item.settings).toEqual({ allow_change: true });
  });
});

describe("word cloud", () => {
  const base: ItemFields = {
    type: "word_cloud",
    content: { prompt: "One word for today" },
    answer_key: null,
    settings: {},
  };

  it("accepts a prompt and defaults to 3 entries with the filter off", () => {
    const result = validateItem(base);
    expect(result.ok && result.item.settings).toEqual({
      allow_change: true,
      max_entries: 3,
      profanity_filter: false,
    });
  });

  it("limits entries to between 1 and 5", () => {
    expect(issuesOf({ ...base, settings: { max_entries: 0 } })).toEqual([
      "settings.max_entries: Allow at least 1 entry.",
    ]);
    expect(issuesOf({ ...base, settings: { max_entries: 6 } })).toEqual([
      "settings.max_entries: Allow at most 5 entries.",
    ]);
    expect(validateItem({ ...base, settings: { max_entries: 5 } }).ok).toBe(true);
  });

  it("rejects an answer key", () => {
    expect(issuesOf({ ...base, answer_key: { correct_option_ids: ["a"] } })).toEqual([
      "answer_key: This question type has no correct answer.",
    ]);
  });
});

describe("free text", () => {
  it("accepts a prompt and rejects an empty or overlong one", () => {
    const base: ItemFields = { type: "free_text", content: {}, answer_key: null, settings: {} };
    expect(validateItem({ ...base, content: { prompt: "Any questions?" } }).ok).toBe(true);
    expect(issuesOf({ ...base, content: { prompt: "" } })).toEqual([
      "content.prompt: Enter a question.",
    ]);
    expect(issuesOf({ ...base, content: { prompt: "x".repeat(501) } })).toEqual([
      "content.prompt: Keep the question under 500 characters.",
    ]);
  });
});

describe("rating", () => {
  const base: ItemFields = {
    type: "rating",
    content: { prompt: "How confident are you?", min: 1, max: 5 },
    answer_key: null,
    settings: {},
  };

  it("accepts scales of 1 to 5 and 1 to 10 with optional labels", () => {
    expect(validateItem(base).ok).toBe(true);
    const labelled = { ...(base.content as object), max: 10, min_label: "Lost", max_label: "Sure" };
    expect(validateItem({ ...base, content: labelled }).ok).toBe(true);
  });

  it("rejects other scales", () => {
    expect(issuesOf({ ...base, content: { prompt: "?", min: 1, max: 7 } })).toEqual([
      "content.max: Choose a scale of 1 to 5 or 1 to 10.",
    ]);
    expect(validateItem({ ...base, content: { prompt: "?", min: 0, max: 5 } }).ok).toBe(false);
  });

  it("rejects a label over 40 characters", () => {
    const content = { ...(base.content as object), min_label: "x".repeat(41) };
    expect(issuesOf({ ...base, content })).toEqual([
      "content.min_label: Keep labels under 40 characters.",
    ]);
  });
});

describe("slide", () => {
  it("accepts an empty content object or a title, and no answer key", () => {
    const base: ItemFields = { type: "slide", content: {}, answer_key: null, settings: {} };
    expect(validateItem(base).ok).toBe(true);
    expect(validateItem({ ...base, content: { title: "Introduction" } }).ok).toBe(true);
    expect(validateItem({ ...base, answer_key: { correct_option_ids: ["a"] } }).ok).toBe(false);
  });
});

describe("defaultQuestion", () => {
  it("produces a valid item for every question type", () => {
    let n = 0;
    for (const type of QUESTION_TYPES) {
      const fields = defaultQuestion(type, () => `id${n++}`);
      expect(validateItem({ type, ...fields }).ok, type).toBe(true);
    }
  });
});

describe("deck settings", () => {
  it("defaults to auto open and anonymous", () => {
    expect(deckSettingsSchema.parse({})).toEqual({
      auto_open: true,
      default_identity_mode: "anonymous",
    });
    expect(deckSettingsSchema.safeParse({ default_identity_mode: "secret" }).success).toBe(false);
  });
});

describe("response payloads", () => {
  it("mcq takes exactly one option", () => {
    expect(mcqPayloadSchema.safeParse({ option_ids: ["a"] }).success).toBe(true);
    expect(mcqPayloadSchema.safeParse({ option_ids: [] }).success).toBe(false);
    expect(mcqPayloadSchema.safeParse({ option_ids: ["a", "b"] }).success).toBe(false);
  });

  it("multi takes one or more options", () => {
    expect(choicePayloadSchema.safeParse({ option_ids: ["a", "b"] }).success).toBe(true);
    expect(choicePayloadSchema.safeParse({ option_ids: [] }).success).toBe(false);
  });

  it("word cloud entries are trimmed and at most 25 characters", () => {
    expect(wordCloudPayloadSchema.parse({ entries: ["  hello "] })).toEqual({ entries: ["hello"] });
    expect(wordCloudPayloadSchema.safeParse({ entries: ["x".repeat(26)] }).success).toBe(false);
    expect(wordCloudPayloadSchema.safeParse({ entries: [] }).success).toBe(false);
    expect(
      wordCloudPayloadSchema.safeParse({ entries: ["a", "b", "c", "d", "e", "f"] }).success,
    ).toBe(false);
  });

  it("free text is at most 500 characters and not blank", () => {
    expect(freeTextPayloadSchema.safeParse({ text: "x".repeat(500) }).success).toBe(true);
    expect(freeTextPayloadSchema.safeParse({ text: "x".repeat(501) }).success).toBe(false);
    expect(freeTextPayloadSchema.safeParse({ text: "   " }).success).toBe(false);
  });

  it("rating takes a whole number", () => {
    expect(ratingPayloadSchema.safeParse({ value: 4 }).success).toBe(true);
    expect(ratingPayloadSchema.safeParse({ value: 4.5 }).success).toBe(false);
    expect(ratingPayloadSchema.safeParse({ value: "4" }).success).toBe(false);
  });
});
