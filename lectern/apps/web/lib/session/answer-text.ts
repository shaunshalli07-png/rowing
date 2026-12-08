import type { ItemType } from "@lectern/shared";
import { readOptions } from "@/lib/editor/drafts";

// An answer as plain text, for the review pack and the CSV export.
// Chosen options are given by their text, in the order of the question.
export function answerText(type: ItemType | string, content: unknown, payload: unknown): string {
  const answer = (payload ?? {}) as {
    option_ids?: unknown;
    value?: unknown;
    entries?: unknown;
    text?: unknown;
  };
  switch (type) {
    case "mcq":
    case "multi": {
      const chosen = Array.isArray(answer.option_ids) ? answer.option_ids : [];
      return readOptions(content)
        .filter((option) => chosen.includes(option.id))
        .map((option) => option.text)
        .join("; ");
    }
    case "rating":
      return typeof answer.value === "number" ? String(answer.value) : "";
    case "word_cloud":
      return Array.isArray(answer.entries) ? answer.entries.map(String).join("; ") : "";
    case "free_text":
      return typeof answer.text === "string" ? answer.text : "";
    default:
      return "";
  }
}
