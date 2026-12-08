import { z } from "zod";

// Content, answer key, settings and payload shapes for every item type
// (build plan section 6.1). Shared by the web app, the API and the worker.

export const ITEM_TYPES = ["slide", "mcq", "multi", "word_cloud", "free_text", "rating"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const QUESTION_TYPES = ["mcq", "multi", "word_cloud", "free_text", "rating"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const itemTypeSchema = z.enum(ITEM_TYPES);
export const questionTypeSchema = z.enum(QUESTION_TYPES);

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  slide: "Slide",
  mcq: "Multiple choice",
  multi: "Multiple select",
  word_cloud: "Word cloud",
  free_text: "Free text",
  rating: "Rating",
};

export const LIMITS = {
  promptMax: 500,
  optionsMin: 2,
  optionsMax: 8,
  optionTextMax: 200,
  explanationMax: 1000,
  labelMax: 40,
  wordCloudEntryMax: 25,
  wordCloudMaxEntries: 5,
  freeTextMax: 500,
  slideTitleMax: 200,
  extractedTextMax: 20_000,
  speakerNotesMax: 20_000,
} as const;

const prompt = z
  .string()
  .trim()
  .min(1, "Enter a question.")
  .max(LIMITS.promptMax, `Keep the question under ${LIMITS.promptMax} characters.`);

const optionSchema = z.object({
  id: z.string().min(1).max(40),
  text: z
    .string()
    .trim()
    .min(1, "Option text cannot be empty.")
    .max(LIMITS.optionTextMax, `Keep each option under ${LIMITS.optionTextMax} characters.`),
});
export type Option = z.infer<typeof optionSchema>;

// ---- Content ----

export const choiceContentSchema = z.object({
  prompt,
  options: z
    .array(optionSchema)
    .min(LIMITS.optionsMin, `Add at least ${LIMITS.optionsMin} options.`)
    .max(LIMITS.optionsMax, `Use no more than ${LIMITS.optionsMax} options.`)
    .refine((options) => new Set(options.map((option) => option.id)).size === options.length, {
      message: "Each option needs its own id.",
    }),
});
export type ChoiceContent = z.infer<typeof choiceContentSchema>;

export const promptContentSchema = z.object({ prompt });
export type PromptContent = z.infer<typeof promptContentSchema>;

const label = z
  .string()
  .trim()
  .max(LIMITS.labelMax, `Keep labels under ${LIMITS.labelMax} characters.`);

export const ratingContentSchema = z.object({
  prompt,
  min: z.literal(1),
  max: z.union([z.literal(5), z.literal(10)], "Choose a scale of 1 to 5 or 1 to 10."),
  min_label: label.optional(),
  max_label: label.optional(),
});
export type RatingContent = z.infer<typeof ratingContentSchema>;

export const slideContentSchema = z.object({
  title: z.string().trim().max(LIMITS.slideTitleMax).optional(),
});
export type SlideContent = z.infer<typeof slideContentSchema>;

// ---- Answer keys (private until reveal) ----

export const choiceAnswerKeySchema = z
  .object({
    correct_option_ids: z.array(z.string().min(1)).min(1, "Mark at least one correct option."),
    explanation: z
      .string()
      .trim()
      .max(LIMITS.explanationMax, `Keep the explanation under ${LIMITS.explanationMax} characters.`)
      .optional(),
  })
  .nullable();
export type ChoiceAnswerKey = z.infer<typeof choiceAnswerKeySchema>;

// ---- Settings ----

const questionSettings = { allow_change: z.boolean().default(true) };

export const questionSettingsSchema = z.object(questionSettings);
export const wordCloudSettingsSchema = z.object({
  ...questionSettings,
  max_entries: z
    .number()
    .int()
    .min(1, "Allow at least 1 entry.")
    .max(LIMITS.wordCloudMaxEntries, `Allow at most ${LIMITS.wordCloudMaxEntries} entries.`)
    .default(3),
  profanity_filter: z.boolean().default(false),
});
export const slideSettingsSchema = z.object({});

export const deckSettingsSchema = z.object({
  auto_open: z.boolean().default(true),
  default_identity_mode: z.enum(["anonymous", "named"]).default("anonymous"),
});
export type DeckSettings = z.infer<typeof deckSettingsSchema>;

// ---- Response payloads ----

export const choicePayloadSchema = z.object({
  option_ids: z.array(z.string().min(1)).min(1).max(LIMITS.optionsMax),
});
export const mcqPayloadSchema = z.object({ option_ids: z.array(z.string().min(1)).length(1) });
export const wordCloudPayloadSchema = z.object({
  entries: z
    .array(z.string().trim().min(1).max(LIMITS.wordCloudEntryMax))
    .min(1)
    .max(LIMITS.wordCloudMaxEntries),
});
export const freeTextPayloadSchema = z.object({
  text: z.string().trim().min(1).max(LIMITS.freeTextMax),
});
export const ratingPayloadSchema = z.object({ value: z.number().int() });

export const payloadSchemas = {
  mcq: mcqPayloadSchema,
  multi: choicePayloadSchema,
  word_cloud: wordCloudPayloadSchema,
  free_text: freeTextPayloadSchema,
  rating: ratingPayloadSchema,
} as const satisfies Record<QuestionType, z.ZodType>;

// ---- Whole item validation ----

export type ItemFields = {
  type: ItemType;
  content: unknown;
  answer_key: unknown;
  settings: unknown;
};

export type ValidItem =
  | { type: "slide"; content: SlideContent; answer_key: null; settings: Record<string, never> }
  | {
      type: "mcq" | "multi";
      content: ChoiceContent;
      answer_key: ChoiceAnswerKey;
      settings: z.infer<typeof questionSettingsSchema>;
    }
  | {
      type: "word_cloud";
      content: PromptContent;
      answer_key: null;
      settings: z.infer<typeof wordCloudSettingsSchema>;
    }
  | {
      type: "free_text";
      content: PromptContent;
      answer_key: null;
      settings: z.infer<typeof questionSettingsSchema>;
    }
  | {
      type: "rating";
      content: RatingContent;
      answer_key: null;
      settings: z.infer<typeof questionSettingsSchema>;
    };

// A problem with one field. `path` is dotted, for example "content.options.1.text".
export type ItemIssue = { path: string; message: string };

export type ItemValidation = { ok: true; item: ValidItem } | { ok: false; issues: ItemIssue[] };

const noAnswerKey = z.null({ error: "This question type has no correct answer." }).optional();

function schemaFor(type: ItemType) {
  switch (type) {
    case "slide":
      return z.object({
        content: slideContentSchema,
        answer_key: noAnswerKey,
        settings: slideSettingsSchema,
      });
    case "mcq":
    case "multi":
      return z
        .object({
          content: choiceContentSchema,
          answer_key: choiceAnswerKeySchema.optional(),
          settings: questionSettingsSchema,
        })
        .superRefine((item, ctx) => {
          const key = item.answer_key;
          if (!key) return;
          const optionIds = new Set(item.content.options.map((option) => option.id));
          if (key.correct_option_ids.some((id) => !optionIds.has(id))) {
            ctx.addIssue({
              code: "custom",
              path: ["answer_key", "correct_option_ids"],
              message: "The correct answer must be one of the options.",
            });
          }
          if (new Set(key.correct_option_ids).size !== key.correct_option_ids.length) {
            ctx.addIssue({
              code: "custom",
              path: ["answer_key", "correct_option_ids"],
              message: "Each correct option can only be listed once.",
            });
          }
          if (type === "mcq" && key.correct_option_ids.length > 1) {
            ctx.addIssue({
              code: "custom",
              path: ["answer_key", "correct_option_ids"],
              message: "Multiple choice has one correct option. Use multiple select for more.",
            });
          }
        });
    case "word_cloud":
      return z.object({
        content: promptContentSchema,
        answer_key: noAnswerKey,
        settings: wordCloudSettingsSchema,
      });
    case "free_text":
      return z.object({
        content: promptContentSchema,
        answer_key: noAnswerKey,
        settings: questionSettingsSchema,
      });
    case "rating":
      return z.object({
        content: ratingContentSchema,
        answer_key: noAnswerKey,
        settings: questionSettingsSchema,
      });
  }
}

// Validates and normalises an item of any type. Unknown keys are dropped.
export function validateItem(fields: ItemFields): ItemValidation {
  const result = schemaFor(fields.type).safeParse({
    content: fields.content ?? {},
    answer_key: fields.answer_key ?? null,
    settings: fields.settings ?? {},
  });
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    };
  }
  const { content, settings } = result.data;
  const answer_key = result.data.answer_key ?? null;
  return { ok: true, item: { type: fields.type, content, answer_key, settings } as ValidItem };
}

// What a new question starts as. It is valid, so it can be saved straight away.
export function defaultQuestion(
  type: QuestionType,
  newId: () => string,
): { content: unknown; answer_key: null; settings: unknown } {
  const base = { prompt: "Untitled question" };
  switch (type) {
    case "mcq":
    case "multi":
      return {
        content: {
          ...base,
          options: [
            { id: newId(), text: "Option 1" },
            { id: newId(), text: "Option 2" },
          ],
        },
        answer_key: null,
        settings: { allow_change: true },
      };
    case "word_cloud":
      return {
        content: base,
        answer_key: null,
        settings: { allow_change: true, max_entries: 3, profanity_filter: false },
      };
    case "free_text":
      return { content: base, answer_key: null, settings: { allow_change: true } };
    case "rating":
      return {
        content: { ...base, min: 1, max: 5 },
        answer_key: null,
        settings: { allow_change: true },
      };
  }
}
