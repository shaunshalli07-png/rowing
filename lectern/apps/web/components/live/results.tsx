import type { ItemType } from "@lectern/shared";
import { readAnswerKey, readOptions } from "@/lib/editor/drafts";
import type {
  ChoiceResults as ChoiceData,
  FreeTextResults,
  RatingResults as RatingData,
  WordCloudResults,
} from "@/lib/session/types";
import { cn } from "@/lib/utils";
import { ChoiceResults } from "./choice-results";

type Size = "normal" | "large";

// What to hide or show again: one free text answer, or one word.
export type ModerationTarget = { response_id: string } | { word: string };
type Moderate = (target: ModerationTarget, hidden: boolean) => void;

type Props = {
  type: ItemType;
  content: unknown;
  results: unknown;
  // The answer key, when the viewer may see it.
  answerKey?: unknown;
  myResponse?: unknown;
  // False on the projector when the presenter has turned results off.
  showResults?: boolean;
  size?: Size;
  // The console only: adds a hide button to each entry.
  onModerate?: Moderate;
};

// Results for any question type. Every chart here is built from text in
// lists, so each one is its own text alternative (build plan section 11).
export function ItemResultsView({
  type,
  content,
  results,
  answerKey = null,
  myResponse = null,
  showResults = true,
  size = "normal",
  onModerate,
}: Props) {
  if (type === "slide") return null;

  if (type === "mcq" || type === "multi") {
    const mine = (myResponse as { option_ids?: string[] } | null)?.option_ids ?? null;
    return (
      <ChoiceResults
        size={size}
        options={readOptions(content)}
        results={results as ChoiceData | null}
        showCounts={showResults && results !== null}
        correctIds={answerKey ? readAnswerKey(answerKey).correctIds : null}
        myIds={mine}
      />
    );
  }

  if (!showResults) {
    return (
      <p className={cn("text-muted-foreground", size === "large" && "text-2xl")}>
        Results are hidden for now.
      </p>
    );
  }

  if (type === "rating") {
    return (
      <RatingResults
        content={content}
        results={results as RatingData | null}
        mine={(myResponse as { value?: number } | null)?.value ?? null}
        size={size}
      />
    );
  }
  if (type === "word_cloud") {
    return (
      <WordCloud results={results as WordCloudResults | null} size={size} onModerate={onModerate} />
    );
  }
  return (
    <FreeTextList results={results as FreeTextResults | null} size={size} onModerate={onModerate} />
  );
}

const empty = (size: Size) => (
  <p className={cn("text-muted-foreground", size === "large" && "text-2xl")}>No answers yet.</p>
);

function RatingResults({
  content,
  results,
  mine,
  size,
}: {
  content: unknown;
  results: RatingData | null;
  mine: number | null;
  size: Size;
}) {
  const shape = content as { max?: number; min_label?: string; max_label?: string } | null;
  const max = shape?.max === 10 ? 10 : 5;
  const total = results?.total ?? 0;
  const values = Array.from({ length: max }, (_, index) => index + 1);
  const mean = results?.mean ?? null;
  return (
    <div className={cn("space-y-3", size === "large" && "space-y-5")}>
      <p className={cn("font-medium", size === "large" ? "text-3xl" : "text-base")}>
        {mean === null ? (
          "No answers yet."
        ) : (
          <>
            Average <span data-testid="rating-mean">{Number(mean).toFixed(1)}</span> out of {max}
            <span className="font-normal text-muted-foreground">
              {" "}
              from {total} {total === 1 ? "answer" : "answers"}
            </span>
          </>
        )}
      </p>
      <ul className={cn("space-y-2", size === "large" && "space-y-3")} aria-label="Results">
        {values.map((value) => {
          const count = results?.counts[String(value)] ?? 0;
          const percent = total > 0 ? Math.round((count / total) * 100) : 0;
          const endLabel =
            value === 1 ? shape?.min_label : value === max ? shape?.max_label : undefined;
          return (
            <li
              key={value}
              data-value={value}
              className={cn(
                "grid items-center gap-3",
                size === "large"
                  ? "grid-cols-[7rem_minmax(0,1fr)_7rem] text-2xl"
                  : "grid-cols-[5.5rem_minmax(0,1fr)_5rem] text-base",
              )}
            >
              <span className="min-w-0 font-medium break-words">
                {value}
                {endLabel ? (
                  <span className="block text-xs font-normal text-muted-foreground">
                    {endLabel}
                  </span>
                ) : null}
                {mine === value ? (
                  <span className="block text-xs font-semibold text-primary">Your answer</span>
                ) : null}
              </span>
              <span
                aria-hidden
                className={cn(
                  "w-full overflow-hidden rounded-sm bg-muted",
                  size === "large" ? "h-6" : "h-3",
                )}
              >
                <span
                  className="block h-full rounded-sm bg-primary motion-safe:transition-[width]"
                  style={{ width: `${percent}%` }}
                />
              </span>
              <span className="text-right tabular-nums" data-count={count}>
                {count} ({percent}%)
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const hideButton =
  "shrink-0 rounded-md border border-input px-2 py-1 text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring";

function WordCloud({
  results,
  size,
  onModerate,
}: {
  results: WordCloudResults | null;
  size: Size;
  onModerate?: Moderate;
}) {
  const words = results?.words ?? [];
  const shown = words.filter((word) => !word.hidden);
  if (words.length === 0) return empty(size);
  const most = Math.max(1, ...shown.map((word) => word.n));
  const [smallest, largest] = size === "large" ? [1.5, 5] : [1, 2.75];

  return (
    <div className="space-y-4">
      {/* The picture. The list below says the same thing in words. */}
      <div
        aria-hidden
        data-testid="word-cloud"
        className="flex flex-wrap items-baseline justify-center gap-x-5 gap-y-1 leading-tight"
      >
        {shown.map((word, index) => (
          <span
            key={word.text}
            className={cn("font-semibold break-all", index % 3 === 1 && "text-primary")}
            style={{
              fontSize: `${smallest + ((largest - smallest) * (word.n - 1)) / Math.max(1, most - 1)}rem`,
            }}
          >
            {word.text}
          </span>
        ))}
      </div>
      <ol aria-label="Words by number of answers" className={onModerate ? "space-y-1" : "sr-only"}>
        {words.map((word) => (
          <li
            key={word.text}
            data-word={word.text}
            data-hidden={word.hidden ? "" : undefined}
            className="flex items-center justify-between gap-3 text-base"
          >
            <span
              className={cn(
                "min-w-0 break-all",
                word.hidden && "text-muted-foreground line-through",
              )}
            >
              {word.text}
              <span className="text-muted-foreground no-underline">
                , {word.n} {word.n === 1 ? "person" : "people"}
              </span>
              {word.hidden ? <span className="ml-2 text-sm">(hidden)</span> : null}
            </span>
            {onModerate ? (
              <button
                type="button"
                className={hideButton}
                aria-label={`${word.hidden ? "Show" : "Hide"} the word ${word.text}`}
                onClick={() => onModerate({ word: word.text }, !word.hidden)}
              >
                {word.hidden ? "Show" : "Hide"}
              </button>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

function FreeTextList({
  results,
  size,
  onModerate,
}: {
  results: FreeTextResults | null;
  size: Size;
  onModerate?: Moderate;
}) {
  const entries = results?.entries ?? [];
  if (entries.length === 0) return empty(size);
  return (
    <ul
      aria-label="Answers"
      className={cn(
        "space-y-2 overflow-y-auto",
        size === "large" ? "max-h-[55vh] text-2xl" : "max-h-96 text-base",
      )}
      // Scrollable regions must be reachable by keyboard.
      tabIndex={0}
    >
      {entries.map((entry) => (
        <li
          key={entry.id}
          data-entry-id={entry.id}
          data-hidden={entry.hidden ? "" : undefined}
          className="flex items-start justify-between gap-3 rounded-md border border-border bg-background p-3"
        >
          {/* Participant text is always rendered as text, never as HTML. */}
          <span
            className={cn(
              "min-w-0 break-words whitespace-pre-wrap",
              entry.hidden && "text-muted-foreground line-through",
            )}
          >
            {entry.text}
            {entry.hidden ? <span className="ml-2 text-sm no-underline">(hidden)</span> : null}
          </span>
          {onModerate ? (
            <button
              type="button"
              className={hideButton}
              aria-label={`${entry.hidden ? "Show" : "Hide"} this answer`}
              onClick={() => onModerate({ response_id: entry.id }, !entry.hidden)}
            >
              {entry.hidden ? "Show" : "Hide"}
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
