"use client";

import { useId, type ReactNode } from "react";
import { ITEM_TYPE_LABELS, LIMITS, type ItemIssue } from "@lectern/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { EditorItem } from "@/lib/decks/types";
import {
  buildAnswerKey,
  newOptionId,
  patchObject,
  readAnswerKey,
  readOptions,
  readPrompt,
  readRating,
  readSettings,
} from "@/lib/editor/drafts";
import { cn } from "@/lib/utils";

export type ItemPatch = Partial<
  Pick<EditorItem, "content" | "answer_key" | "settings" | "extracted_text" | "speaker_notes">
>;

type Props = {
  item: EditorItem;
  issues: ItemIssue[];
  onChange: (patch: ItemPatch) => void;
  onDelete: () => void;
};

const textareaClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-base placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function PropertiesPanel({ item, issues, onChange, onDelete }: Props) {
  const messages = (test: (path: string) => boolean) =>
    issues.filter((issue) => test(issue.path)).map((issue) => issue.message);

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">{ITEM_TYPE_LABELS[item.type]}</h2>

      {item.type === "slide" ? (
        <SlideFields item={item} onChange={onChange} />
      ) : (
        <QuestionFields item={item} messages={messages} onChange={onChange} />
      )}

      <div className="border-t border-border pt-4">
        <Button type="button" variant="outline" className="text-destructive" onClick={onDelete}>
          Delete this {item.type === "slide" ? "slide" : "question"}
        </Button>
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  errors = [],
  children,
}: {
  label: string;
  hint?: string;
  errors?: string[];
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [hint ? hintId : null, errors.length ? errorId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {children({ id, describedBy, invalid: errors.length > 0 })}
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <Errors id={errorId} messages={errors} />
    </div>
  );
}

function Errors({ id, messages }: { id?: string; messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <p id={id} role="alert" className="text-sm font-medium text-destructive">
      {messages.join(" ")}
    </p>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input
        type="checkbox"
        className="size-5 shrink-0 accent-primary"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

function SlideFields({ item, onChange }: Pick<Props, "item" | "onChange">) {
  return (
    <>
      <Field
        label="Alt text"
        hint="Describes the slide for people using a screen reader. Participants do not see it."
      >
        {({ id, describedBy }) => (
          <textarea
            id={id}
            aria-describedby={describedBy}
            className={textareaClass}
            rows={5}
            maxLength={LIMITS.extractedTextMax}
            value={item.extracted_text ?? ""}
            onChange={(event) => onChange({ extracted_text: event.target.value })}
          />
        )}
      </Field>
      <Field label="Speaker notes" hint="Only you see these, on the presenter console.">
        {({ id, describedBy }) => (
          <textarea
            id={id}
            aria-describedby={describedBy}
            className={textareaClass}
            rows={5}
            maxLength={LIMITS.speakerNotesMax}
            value={item.speaker_notes ?? ""}
            onChange={(event) => onChange({ speaker_notes: event.target.value })}
          />
        )}
      </Field>
    </>
  );
}

function QuestionFields({
  item,
  messages,
  onChange,
}: Pick<Props, "item" | "onChange"> & { messages: (test: (path: string) => boolean) => string[] }) {
  const settings = readSettings(item.settings);
  const setContent = (patch: Record<string, unknown>) =>
    onChange({ content: patchObject(item.content, patch) });
  const setSettings = (patch: Record<string, unknown>) =>
    onChange({ settings: patchObject(item.settings, patch) });

  return (
    <>
      <Field label="Question" errors={messages((path) => path === "content.prompt")}>
        {({ id, describedBy, invalid }) => (
          <textarea
            id={id}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            className={textareaClass}
            rows={3}
            value={readPrompt(item.content)}
            onChange={(event) => setContent({ prompt: event.target.value })}
          />
        )}
      </Field>

      {item.type === "mcq" || item.type === "multi" ? (
        <ChoiceFields item={item} messages={messages} onChange={onChange} />
      ) : null}

      {item.type === "rating" ? (
        <RatingFields item={item} messages={messages} setContent={setContent} />
      ) : null}

      {item.type === "word_cloud" ? (
        <>
          <Field
            label="Entries per participant"
            errors={messages((path) => path === "settings.max_entries")}
          >
            {({ id }) => (
              <select
                id={id}
                className={cn(textareaClass, "min-h-11")}
                value={settings.max_entries}
                onChange={(event) => setSettings({ max_entries: Number(event.target.value) })}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Check
            label="Filter out profanity"
            checked={settings.profanity_filter}
            onChange={(profanity_filter) => setSettings({ profanity_filter })}
          />
        </>
      ) : null}

      <Check
        label="Let participants change their answer while the question is open"
        checked={settings.allow_change}
        onChange={(allow_change) => setSettings({ allow_change })}
      />

      <Errors
        messages={messages(
          (path) =>
            !path.startsWith("content.prompt") &&
            !path.startsWith("content.options") &&
            !path.startsWith("answer_key") &&
            !path.startsWith("content.m") &&
            path !== "settings.max_entries",
        )}
      />
    </>
  );
}

function ChoiceFields({
  item,
  messages,
  onChange,
}: Pick<Props, "item" | "onChange"> & { messages: (test: (path: string) => boolean) => string[] }) {
  const options = readOptions(item.content);
  const { correctIds, explanation } = readAnswerKey(item.answer_key);
  const single = item.type === "mcq";
  const explanationId = useId();

  const setOptions = (next: typeof options, nextCorrect = correctIds) =>
    onChange({
      content: patchObject(item.content, { options: next }),
      answer_key: buildAnswerKey(nextCorrect, explanation),
    });

  const toggleCorrect = (id: string) => {
    const isCorrect = correctIds.includes(id);
    const next = single
      ? isCorrect
        ? []
        : [id]
      : isCorrect
        ? correctIds.filter((other) => other !== id)
        : [...correctIds, id];
    onChange({ answer_key: buildAnswerKey(next, explanation) });
  };

  return (
    <>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Options</legend>
        <p className="text-sm text-muted-foreground">
          Tick the correct {single ? "option" : "options"}, or leave all unticked for a poll.
        </p>
        <ul className="space-y-2">
          {options.map((option, index) => {
            const optionErrors = messages((path) => path === `content.options.${index}.text`);
            return (
              <li key={option.id} className="space-y-1">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    aria-label={`Option ${index + 1} is correct`}
                    checked={correctIds.includes(option.id)}
                    onChange={() => toggleCorrect(option.id)}
                  />
                  <Input
                    aria-label={`Option ${index + 1}`}
                    aria-invalid={optionErrors.length > 0}
                    value={option.text}
                    onChange={(event) =>
                      setOptions(
                        options.map((other) =>
                          other.id === option.id ? { ...other, text: event.target.value } : other,
                        ),
                      )
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    className="shrink-0 px-3"
                    aria-label={`Remove option ${index + 1}`}
                    onClick={() =>
                      setOptions(
                        options.filter((other) => other.id !== option.id),
                        correctIds.filter((id) => id !== option.id),
                      )
                    }
                  >
                    <span aria-hidden>×</span>
                  </Button>
                </div>
                <Errors messages={optionErrors} />
              </li>
            );
          })}
        </ul>
        <Errors
          messages={messages(
            (path) => path === "content.options" || path === "answer_key.correct_option_ids",
          )}
        />
        <Button
          type="button"
          variant="outline"
          disabled={options.length >= LIMITS.optionsMax}
          onClick={() => setOptions([...options, { id: newOptionId(), text: "" }])}
        >
          Add option
        </Button>
      </fieldset>

      <div className="space-y-1.5">
        <label htmlFor={explanationId} className="block text-sm font-medium">
          Explanation
        </label>
        <textarea
          id={explanationId}
          className={cn(textareaClass, "disabled:opacity-50")}
          rows={3}
          disabled={correctIds.length === 0}
          aria-describedby={`${explanationId}-hint`}
          value={explanation}
          onChange={(event) =>
            onChange({ answer_key: buildAnswerKey(correctIds, event.target.value) })
          }
        />
        <p id={`${explanationId}-hint`} className="text-sm text-muted-foreground">
          {correctIds.length === 0
            ? "Tick a correct option to add an explanation."
            : "Shown to participants when you reveal the answer."}
        </p>
        <Errors messages={messages((path) => path === "answer_key.explanation")} />
      </div>
    </>
  );
}

function RatingFields({
  item,
  messages,
  setContent,
}: {
  item: EditorItem;
  messages: (test: (path: string) => boolean) => string[];
  setContent: (patch: Record<string, unknown>) => void;
}) {
  const rating = readRating(item.content);
  return (
    <>
      <Field label="Scale" errors={messages((path) => path === "content.max")}>
        {({ id }) => (
          <select
            id={id}
            className={cn(textareaClass, "min-h-11")}
            value={rating.max}
            onChange={(event) => setContent({ min: 1, max: Number(event.target.value) })}
          >
            <option value={5}>1 to 5</option>
            <option value={10}>1 to 10</option>
          </select>
        )}
      </Field>
      <Field label="Label for 1" errors={messages((path) => path === "content.min_label")}>
        {({ id, invalid }) => (
          <Input
            id={id}
            aria-invalid={invalid}
            value={rating.min_label}
            onChange={(event) => setContent({ min_label: event.target.value || undefined })}
          />
        )}
      </Field>
      <Field
        label={`Label for ${rating.max}`}
        errors={messages((path) => path === "content.max_label")}
      >
        {({ id, invalid }) => (
          <Input
            id={id}
            aria-invalid={invalid}
            value={rating.max_label}
            onChange={(event) => setContent({ max_label: event.target.value || undefined })}
          />
        )}
      </Field>
    </>
  );
}
