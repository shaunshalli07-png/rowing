"use client";

import { useState } from "react";
import { LIMITS } from "@lectern/shared";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/editor/client-api";
import { readAnswerKey, readOptions, readPrompt, readRating } from "@/lib/editor/drafts";
import type { ParticipantItem } from "@/lib/session/types";
import { cn } from "@/lib/utils";
import { ItemResultsView } from "./results";

export type QuestionItem = Pick<
  ParticipantItem,
  | "id"
  | "type"
  | "status"
  | "content"
  | "my_response"
  | "answer_key"
  | "results"
  | "allow_change"
  | "max_entries"
>;

type Props = {
  item: QuestionItem;
  // Sends the answer and resolves with it as the server stored it.
  send: (payload: unknown) => Promise<unknown>;
  onSent?: () => void;
};

// What the participant has entered so far, for whichever type this is.
type Draft = { option_ids: string[]; value: number | null; entries: string[]; text: string };

function draftFrom(item: QuestionItem, response: unknown): Draft {
  const sent = (response ?? {}) as Partial<Draft>;
  const slots = item.max_entries ?? 3;
  const entries = Array.isArray(sent.entries) ? sent.entries : [];
  return {
    option_ids: Array.isArray(sent.option_ids) ? sent.option_ids : [],
    value: typeof sent.value === "number" ? sent.value : null,
    entries: Array.from({ length: slots }, (_, index) => entries[index] ?? ""),
    text: typeof sent.text === "string" ? sent.text : "",
  };
}

// The payload to send, or null while the answer is incomplete.
function payloadOf(item: QuestionItem, draft: Draft): unknown {
  switch (item.type) {
    case "mcq":
    case "multi":
      return draft.option_ids.length > 0 ? { option_ids: draft.option_ids } : null;
    case "rating":
      return draft.value === null ? null : { value: draft.value };
    case "word_cloud": {
      const entries = draft.entries.map((entry) => entry.trim()).filter(Boolean);
      return entries.length > 0 ? { entries } : null;
    }
    case "free_text":
      return draft.text.trim() ? { text: draft.text.trim() } : null;
    default:
      return null;
  }
}

// Compares answers whatever order options or entries were given in.
const fingerprint = (payload: unknown): string => {
  if (!payload) return "";
  const p = payload as Partial<Draft>;
  return JSON.stringify([
    [...(p.option_ids ?? [])].sort(),
    p.value ?? null,
    [...(p.entries ?? [])].map((entry) => entry.trim().toLowerCase()).sort(),
    p.text ?? "",
  ]);
};

// One question as a participant sees it: answering while open, their answer
// when closed, and the results when revealed (build plan section 10.4).
export function Question({ item, send, onSent }: Props) {
  // What this device last sent, so the confirmation shows before the refetch.
  const [justSent, setJustSent] = useState<unknown>(null);
  const answered = justSent ?? item.my_response ?? null;
  const [draft, setDraft] = useState<Draft>(() => draftFrom(item, item.my_response));
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const open = item.status === "open";
  const canChange = open && (answered === null || item.allow_change);
  const payload = payloadOf(item, draft);
  const changed = fingerprint(payload) !== fingerprint(answered);
  const disabled = !canChange || sending;
  const prompt = readPrompt(item.content);

  const edit = (patch: Partial<Draft>) => {
    setProblem(null);
    setDraft((current) => ({ ...current, ...patch }));
  };

  const submit = async () => {
    if (!payload) return;
    setSending(true);
    setProblem(null);
    try {
      const stored = await send(payload);
      setJustSent(stored ?? payload);
      setDraft(draftFrom(item, stored ?? payload));
    } catch (error) {
      setProblem(
        error instanceof ApiError ? error.message : "Your answer was not sent. Try again.",
      );
    } finally {
      setSending(false);
      onSent?.();
    }
  };

  if (item.status === "revealed") {
    const { correctIds, explanation } = readAnswerKey(item.answer_key);
    const chosen = (answered as { option_ids?: string[] } | null)?.option_ids ?? null;
    const marked = correctIds.length > 0 && chosen !== null;
    const gotIt =
      marked &&
      correctIds.length === chosen.length &&
      correctIds.every((id) => chosen.includes(id));
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-medium break-words">{prompt}</h2>
        {marked ? (
          <p
            role="status"
            className={cn("font-semibold", gotIt ? "text-success" : "text-destructive")}
          >
            {gotIt ? "You got it right." : "Not quite."}
          </p>
        ) : null}
        <ItemResultsView
          type={item.type}
          content={item.content}
          results={item.results}
          answerKey={item.answer_key}
          myResponse={answered}
        />
        <OwnAnswer item={item} answered={answered} />
        {explanation ? (
          <div className="rounded-md border border-border bg-muted p-3">
            <p className="text-sm font-medium">Explanation</p>
            <p className="mt-1 break-words whitespace-pre-wrap">{explanation}</p>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2 id={`prompt-${item.id}`} className="text-xl font-medium break-words">
        {prompt}
      </h2>

      {item.type === "mcq" || item.type === "multi" ? (
        <ChoiceInput item={item} draft={draft} edit={edit} disabled={disabled} />
      ) : null}
      {item.type === "rating" ? (
        <RatingInput item={item} draft={draft} edit={edit} disabled={disabled} />
      ) : null}
      {item.type === "word_cloud" ? (
        <WordsInput item={item} draft={draft} edit={edit} disabled={disabled} />
      ) : null}
      {item.type === "free_text" ? (
        <TextInput item={item} draft={draft} edit={edit} disabled={disabled} />
      ) : null}

      {item.status === "pending" ? (
        <p className="text-muted-foreground">The presenter has not opened this question yet.</p>
      ) : null}

      {item.status === "closed" ? (
        <p role="status" className="font-medium">
          Answers closed.{" "}
          {answered === null ? "You did not answer this one." : "Your answer is shown above."}
        </p>
      ) : null}

      {open ? (
        <div className="space-y-2">
          {canChange ? (
            <Button type="submit" className="w-full" disabled={sending || !payload || !changed}>
              {sending ? "Sending" : answered === null ? "Send answer" : "Change answer"}
            </Button>
          ) : null}
          {answered !== null && !changed ? (
            <p role="status" className="font-medium text-success">
              <span aria-hidden>✓ </span>Answer sent.
              {item.allow_change ? (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  You can change it until the question closes.
                </span>
              ) : null}
            </p>
          ) : null}
          {problem ? (
            <p role="alert" className="font-medium text-destructive">
              {problem}
            </p>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

type InputProps = {
  item: QuestionItem;
  draft: Draft;
  edit: (patch: Partial<Draft>) => void;
  disabled: boolean;
};

const choiceClass = (chosen: boolean) =>
  cn(
    "flex min-h-12 w-full items-center gap-3 rounded-md border px-3 py-2 text-left text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-70",
    chosen ? "border-primary bg-primary/10 font-medium" : "border-input",
  );

function ChoiceInput({ item, draft, edit, disabled }: InputProps) {
  const single = item.type === "mcq";
  const toggle = (id: string) =>
    edit({
      option_ids: single
        ? [id]
        : draft.option_ids.includes(id)
          ? draft.option_ids.filter((other) => other !== id)
          : [...draft.option_ids, id],
    });
  return (
    <>
      {!single ? <p className="text-sm text-muted-foreground">Choose all that apply.</p> : null}
      <div role={single ? "radiogroup" : "group"} aria-label="Options" className="space-y-2">
        {readOptions(item.content).map((option) => {
          const chosen = draft.option_ids.includes(option.id);
          return (
            <button
              key={option.id}
              type="button"
              role={single ? "radio" : "checkbox"}
              aria-checked={chosen}
              disabled={disabled}
              onClick={() => toggle(option.id)}
              className={choiceClass(chosen)}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center border-2",
                  single ? "rounded-full" : "rounded-sm",
                  chosen ? "border-primary bg-primary text-primary-foreground" : "border-input",
                )}
              >
                {chosen ? <span className="text-xs leading-none">✓</span> : null}
              </span>
              <span className="min-w-0 break-words">{option.text}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function RatingInput({ item, draft, edit, disabled }: InputProps) {
  const { max, min_label, max_label } = readRating(item.content);
  return (
    <div className="space-y-2">
      <div
        role="radiogroup"
        aria-label={`Rating from 1 to ${max}`}
        className="grid grid-cols-5 gap-2"
      >
        {Array.from({ length: max }, (_, index) => index + 1).map((value) => {
          const chosen = draft.value === value;
          const end = value === 1 ? min_label : value === max ? max_label : "";
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={end ? `${value}, ${end}` : String(value)}
              disabled={disabled}
              onClick={() => edit({ value })}
              className={cn(
                "flex min-h-12 items-center justify-center rounded-md border text-lg font-medium tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-70",
                chosen ? "border-primary bg-primary text-primary-foreground" : "border-input",
              )}
            >
              {value}
            </button>
          );
        })}
      </div>
      {min_label || max_label ? (
        <p className="flex justify-between gap-4 text-sm text-muted-foreground">
          <span>1{min_label ? `: ${min_label}` : ""}</span>
          <span className="text-right">
            {max}
            {max_label ? `: ${max_label}` : ""}
          </span>
        </p>
      ) : null}
    </div>
  );
}

const fieldClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-70";

function WordsInput({ item, draft, edit, disabled }: InputProps) {
  const slots = draft.entries.length;
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        {slots === 1
          ? `One word or short phrase, up to ${LIMITS.wordCloudEntryMax} characters.`
          : `Up to ${slots} words or short phrases, each up to ${LIMITS.wordCloudEntryMax} characters.`}
      </p>
      {draft.entries.map((entry, index) => (
        <div key={index}>
          <label htmlFor={`entry-${item.id}-${index}`} className="sr-only">
            {slots === 1 ? "Your entry" : `Entry ${index + 1}`}
          </label>
          <input
            id={`entry-${item.id}-${index}`}
            type="text"
            className={cn(fieldClass, "min-h-12")}
            placeholder={slots === 1 ? "Your entry" : `Entry ${index + 1}`}
            maxLength={LIMITS.wordCloudEntryMax}
            autoComplete="off"
            autoCapitalize="none"
            disabled={disabled}
            value={entry}
            onChange={(event) =>
              edit({
                entries: draft.entries.map((other, at) =>
                  at === index ? event.target.value : other,
                ),
              })
            }
          />
        </div>
      ))}
    </div>
  );
}

function TextInput({ item, draft, edit, disabled }: InputProps) {
  return (
    <div className="space-y-1">
      <label htmlFor={`text-${item.id}`} className="sr-only">
        Your answer
      </label>
      <textarea
        id={`text-${item.id}`}
        className={cn(fieldClass, "min-h-32")}
        placeholder="Your answer"
        maxLength={LIMITS.freeTextMax}
        disabled={disabled}
        value={draft.text}
        onChange={(event) => edit({ text: event.target.value })}
      />
      <p className="text-right text-sm text-muted-foreground tabular-nums">
        {draft.text.length} of {LIMITS.freeTextMax} characters
      </p>
    </div>
  );
}

// For the types whose results do not mark the participant's own answer.
function OwnAnswer({ item, answered }: { item: QuestionItem; answered: unknown }) {
  if (item.type !== "word_cloud" && item.type !== "free_text") return null;
  const mine = answered as { entries?: string[]; text?: string } | null;
  const text = item.type === "word_cloud" ? mine?.entries?.join(", ") : mine?.text;
  return (
    <p className="text-sm">
      <span className="font-medium">Your answer: </span>
      <span className="break-words whitespace-pre-wrap">{text || "you did not answer."}</span>
    </p>
  );
}
