import { readAnswerKey, readOptions } from "@/lib/editor/drafts";
import type { PacedItem } from "@/lib/session/types";
import { cn } from "@/lib/utils";

// The verdict, the correct options and the explanation for one question.
export function Marking({
  item,
  answerKey,
  isCorrect,
}: {
  item: PacedItem;
  answerKey: unknown;
  isCorrect: boolean | null;
}) {
  const { correctIds, explanation } = readAnswerKey(answerKey);
  if (correctIds.length === 0 && !explanation) return null;
  const correct = readOptions(item.content).filter((option) => correctIds.includes(option.id));
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted p-3" data-testid="marking">
      {isCorrect !== null ? (
        <p
          role="status"
          className={cn("font-semibold", isCorrect ? "text-success" : "text-destructive")}
        >
          {isCorrect ? "You got it right." : "Not quite."}
        </p>
      ) : item.my_response === null ? (
        <p className="font-medium">You did not answer this one.</p>
      ) : null}
      {correct.length > 0 ? (
        <p className="break-words">
          <span className="font-medium">
            {correct.length === 1 ? "Correct answer: " : "Correct answers: "}
          </span>
          {correct.map((option) => option.text).join(", ")}
        </p>
      ) : null}
      {explanation ? (
        <div>
          <p className="text-sm font-medium">Explanation</p>
          <p className="mt-1 break-words whitespace-pre-wrap">{explanation}</p>
        </div>
      ) : null}
    </div>
  );
}
