import type { Option } from "@lectern/shared";
import type { ChoiceResults as Results } from "@/lib/session/types";
import { cn } from "@/lib/utils";

type Props = {
  options: Option[];
  results: Results | null;
  // Shown only when given: the presenter always, participants after reveal.
  correctIds?: string[] | null;
  myIds?: string[] | null;
  showCounts?: boolean;
  size?: "normal" | "large";
};

// Horizontal bars built from plain HTML. Each row carries its label, count and
// percentage as text, so the list is its own text alternative.
export function ChoiceResults({
  options,
  results,
  correctIds = null,
  myIds = null,
  showCounts = true,
  size = "normal",
}: Props) {
  const total = results?.total ?? 0;
  return (
    <ul className={cn("space-y-3", size === "large" && "space-y-5")} aria-label="Results">
      {options.map((option) => {
        const count = results?.counts[option.id] ?? 0;
        const percent = total > 0 ? Math.round((count / total) * 100) : 0;
        const correct = correctIds?.includes(option.id) ?? false;
        const mine = myIds?.includes(option.id) ?? false;
        return (
          <li key={option.id} data-option-id={option.id}>
            <div
              className={cn(
                "flex items-baseline justify-between gap-4",
                size === "large" ? "text-2xl lg:text-3xl" : "text-base",
              )}
            >
              <span className="min-w-0 font-medium break-words">
                {option.text}
                {correct ? (
                  <span className="ml-2 font-semibold text-success">
                    <span aria-hidden>✓ </span>Correct answer
                  </span>
                ) : null}
                {mine ? <span className="ml-2 font-semibold text-primary">Your answer</span> : null}
              </span>
              {showCounts ? (
                <span className="shrink-0 tabular-nums" data-count={count}>
                  {count} ({percent}%)
                </span>
              ) : null}
            </div>
            {showCounts ? (
              <div
                aria-hidden
                className={cn(
                  "mt-1 w-full overflow-hidden rounded-sm bg-muted",
                  size === "large" ? "h-6" : "h-3",
                )}
              >
                <div
                  className={cn(
                    "h-full rounded-sm motion-safe:transition-[width]",
                    correct ? "bg-success" : "bg-primary",
                  )}
                  style={{ width: `${percent}%` }}
                />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
