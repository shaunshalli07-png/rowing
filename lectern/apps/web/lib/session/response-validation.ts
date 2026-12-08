import {
  choiceContentSchema,
  payloadSchemas,
  ratingContentSchema,
  wordCloudSettingsSchema,
  type ItemType,
} from "@lectern/shared";
import { containsProfanity, normaliseEntries } from "./word-entries";

export type ResponseItem = {
  type: ItemType;
  content: unknown;
  answer_key: unknown;
  settings: unknown;
};

export type ResponseCheck =
  | { ok: true; payload: Record<string, unknown>; is_correct: boolean | null }
  | { ok: false; code: string; message: string };

const invalid = (message: string): ResponseCheck => ({
  ok: false,
  code: "invalid_payload",
  message,
});

// Validates a response payload against the item it answers (security rule
// 7.6): the payload matches the schema for the item type, and every option id
// exists on the item. Also marks choice answers correct or not. Whether the
// item is open and current is checked in the database, with the write.
export function validateResponse(item: ResponseItem, payload: unknown): ResponseCheck {
  if (item.type === "slide") {
    return { ok: false, code: "not_a_question", message: "That item is not a question." };
  }

  const parsed = payloadSchemas[item.type].safeParse(payload);
  if (!parsed.success) return invalid("That answer is not in the right form.");

  switch (item.type) {
    case "mcq":
    case "multi": {
      const { option_ids } = parsed.data as { option_ids: string[] };
      const content = choiceContentSchema.safeParse(item.content);
      if (!content.success) return invalid("This question cannot take answers.");
      const known = new Set(content.data.options.map((option) => option.id));
      if (new Set(option_ids).size !== option_ids.length) {
        return invalid("Each option can only be chosen once.");
      }
      if (option_ids.some((id) => !known.has(id))) {
        return invalid("That option is not part of this question.");
      }
      const key = item.answer_key as { correct_option_ids?: unknown } | null;
      const correct = Array.isArray(key?.correct_option_ids)
        ? (key.correct_option_ids as string[])
        : null;
      const is_correct =
        correct === null
          ? null
          : correct.length === option_ids.length && correct.every((id) => option_ids.includes(id));
      return { ok: true, payload: { option_ids }, is_correct };
    }
    case "rating": {
      const { value } = parsed.data as { value: number };
      const content = ratingContentSchema.safeParse(item.content);
      if (!content.success) return invalid("This question cannot take answers.");
      if (value < content.data.min || value > content.data.max) {
        return invalid(`Choose a value from ${content.data.min} to ${content.data.max}.`);
      }
      return { ok: true, payload: { value }, is_correct: null };
    }
    case "word_cloud": {
      const settings = wordCloudSettingsSchema.safeParse(item.settings ?? {});
      const max = settings.success ? settings.data.max_entries : 3;
      // Stored in the form they are grouped by, with repeats removed.
      const entries = normaliseEntries((parsed.data as { entries: string[] }).entries);
      if (entries.length === 0) return invalid("Enter at least one word.");
      if (entries.length > max) {
        return invalid(`You can send up to ${max} ${max === 1 ? "entry" : "entries"}.`);
      }
      if (settings.success && settings.data.profanity_filter && entries.some(containsProfanity)) {
        return {
          ok: false,
          code: "entry_not_allowed",
          message: "One of your entries is not allowed in this session. Change it and try again.",
        };
      }
      return { ok: true, payload: { entries }, is_correct: null };
    }
    case "free_text": {
      const { text } = parsed.data as { text: string };
      return { ok: true, payload: { text }, is_correct: null };
    }
  }
}

// Messages for the outcomes of the submit_response database function.
export const SUBMIT_FAILURES: Record<string, { status: number; message: string }> = {
  session_not_found: { status: 404, message: "This session no longer exists." },
  session_not_live: { status: 409, message: "This session is not taking answers." },
  not_a_participant: { status: 401, message: "Join the session again to answer." },
  item_not_in_session: { status: 404, message: "That question is not part of this session." },
  not_a_question: { status: 409, message: "That item is not a question." },
  not_current_item: { status: 409, message: "The presenter has moved on from that question." },
  item_not_open: { status: 409, message: "Answers are closed for this question." },
  already_finished: { status: 409, message: "You have finished, so your answers are locked." },
  change_not_allowed: { status: 409, message: "Your answer has been sent and cannot be changed." },
};
