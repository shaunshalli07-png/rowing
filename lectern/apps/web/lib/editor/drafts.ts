import type { Option } from "@lectern/shared";

// The editor holds item fields while they are being typed, so they may be
// incomplete or invalid. These readers turn stored JSON into forgiving shapes.

type Bag = Record<string, unknown>;
const bag = (value: unknown): Bag =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Bag) : {};
const str = (value: unknown): string => (typeof value === "string" ? value : "");

export function readPrompt(content: unknown): string {
  return str(bag(content).prompt);
}

export function readOptions(content: unknown): Option[] {
  const options = bag(content).options;
  if (!Array.isArray(options)) return [];
  return options.map((option) => ({ id: str(bag(option).id), text: str(bag(option).text) }));
}

export function readRating(content: unknown): {
  max: 5 | 10;
  min_label: string;
  max_label: string;
} {
  const c = bag(content);
  return { max: c.max === 10 ? 10 : 5, min_label: str(c.min_label), max_label: str(c.max_label) };
}

export function readAnswerKey(answerKey: unknown): { correctIds: string[]; explanation: string } {
  const key = bag(answerKey);
  const ids = Array.isArray(key.correct_option_ids)
    ? key.correct_option_ids.filter((id): id is string => typeof id === "string")
    : [];
  return { correctIds: ids, explanation: str(key.explanation) };
}

export function readSettings(settings: unknown): {
  allow_change: boolean;
  max_entries: number;
  profanity_filter: boolean;
} {
  const s = bag(settings);
  return {
    allow_change: s.allow_change !== false,
    max_entries: typeof s.max_entries === "number" ? s.max_entries : 3,
    profanity_filter: s.profanity_filter === true,
  };
}

export function readSlideTitle(content: unknown): string {
  return str(bag(content).title);
}

export function patchObject(value: unknown, patch: Bag): Bag {
  const next = { ...bag(value), ...patch };
  for (const key of Object.keys(next)) {
    if (next[key] === undefined) delete next[key];
  }
  return next;
}

export function buildAnswerKey(correctIds: string[], explanation: string): unknown {
  if (correctIds.length === 0) return null;
  const trimmed = explanation.trim();
  return { correct_option_ids: correctIds, ...(trimmed ? { explanation } : {}) };
}

export function newOptionId(): string {
  return crypto.randomUUID().slice(0, 8);
}
