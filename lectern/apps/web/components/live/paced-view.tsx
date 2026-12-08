"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError, api, json } from "@/lib/editor/client-api";
import { readAnswerKey, readOptions } from "@/lib/editor/drafts";
import type { AnswerFeedback, PacedItem, PacedState } from "@/lib/session/types";
import { cn } from "@/lib/utils";
import { Question } from "./question";

type Props = {
  sessionId: string;
  // The session's state version. A change means the presenter did something
  // (started or ended the activity), so the items are fetched again.
  version: number;
};

// A student-paced session as its participant sees it: every item at once,
// in any order, with a count of what is answered and a confirmed finish.
export function PacedView({ sessionId, version }: Props) {
  const [state, setState] = useState<PacedState | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Feedback that came back with an answer, shown before the next refetch.
  const [feedback, setFeedback] = useState<Record<string, AnswerFeedback>>({});
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    try {
      const next = await api<PacedState>(`/api/s/${sessionId}/paced`);
      setState(next);
      setFailed(false);
      setIndex((current) => current ?? Math.min(next.position, Math.max(0, next.items.length - 1)));
    } catch {
      setFailed(true);
    }
  }, [sessionId]);

  useEffect(() => {
    // Fetching on mount and on each new version is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, version]);

  if (!state) {
    return (
      <div className="my-auto space-y-3 py-10 text-center">
        <p className="text-xl font-semibold">
          {failed ? "We could not load the questions" : "Loading"}
        </p>
        {failed ? (
          <Button type="button" variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        ) : null}
      </div>
    );
  }

  const { items } = state;
  const ended = state.session.status === "ended";
  const locked = ended || state.finished;
  const questions = items.filter((item) => item.type !== "slide");
  const answered = questions.filter((item) => item.my_response !== null).length;
  const at = Math.min(index ?? 0, Math.max(0, items.length - 1));
  const item = items[at];

  const go = (to: number) => {
    setIndex(Math.max(0, Math.min(items.length - 1, to)));
    setConfirming(false);
    // Move focus to the new item so screen reader users hear it.
    requestAnimationFrame(() => heading.current?.focus());
  };

  const finish = async () => {
    setFinishing(true);
    setProblem(null);
    try {
      await api(`/api/s/${sessionId}/paced/finish`, json("POST", {}));
      setConfirming(false);
      await load();
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "That did not work. Try again.");
    } finally {
      setFinishing(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-4">
      {ended ? (
        <p role="status" className="rounded-md border border-border bg-muted p-3 font-medium">
          This session has ended. Your answers are below.
        </p>
      ) : state.finished ? (
        <p role="status" className="rounded-md border border-border bg-muted p-3 font-medium">
          You have finished. Your answers are locked.
        </p>
      ) : null}

      <div className="space-y-1">
        <p className="text-sm font-medium" data-testid="paced-progress">
          Answered {answered} of {questions.length}{" "}
          {questions.length === 1 ? "question" : "questions"}
        </p>
        <progress
          className="h-2 w-full accent-primary"
          max={Math.max(1, questions.length)}
          value={answered}
          aria-label="Questions answered"
        />
      </div>

      <nav aria-label="Items" className="flex flex-wrap gap-2">
        {items.map((other, position) => {
          const done = other.type !== "slide" && other.my_response !== null;
          const kind = other.type === "slide" ? "slide" : "question";
          return (
            <button
              key={other.id}
              type="button"
              onClick={() => go(position)}
              aria-current={position === at ? "step" : undefined}
              aria-label={`Item ${position + 1}, ${kind}${done ? ", answered" : ""}`}
              className={cn(
                "flex size-11 items-center justify-center rounded-md border text-sm font-medium tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                position === at
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input",
              )}
            >
              {position + 1}
              {done ? <span aria-hidden>✓</span> : null}
            </button>
          );
        })}
      </nav>

      <h2 ref={heading} tabIndex={-1} className="text-sm text-muted-foreground outline-none">
        Item {at + 1} of {items.length}
      </h2>

      {item ? (
        <PacedItemView
          key={item.id}
          item={item}
          position={at}
          locked={locked}
          feedback={feedback[item.id] ?? null}
          send={async (payload) => {
            const reply = await api<{ payload: unknown; feedback?: AnswerFeedback }>(
              `/api/s/${sessionId}/responses`,
              json("POST", { session_item_id: item.id, payload }),
            );
            if (reply.feedback) {
              const received = reply.feedback;
              setFeedback((current) => ({ ...current, [item.id]: received }));
            }
            return reply.payload;
          }}
          onSent={() => void load()}
        />
      ) : (
        <p className="text-muted-foreground">There is nothing in this session.</p>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
        <Button type="button" variant="outline" onClick={() => go(at - 1)} disabled={at === 0}>
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => go(at + 1)}
          disabled={at >= items.length - 1}
        >
          Next
        </Button>
        {!locked ? (
          <Button type="button" className="ml-auto" onClick={() => setConfirming(true)}>
            Finish
          </Button>
        ) : null}
      </div>

      {confirming && !locked ? (
        <div
          role="alertdialog"
          aria-labelledby="finish-title"
          aria-describedby="finish-text"
          className="space-y-3 rounded-md border border-border p-4"
        >
          <p id="finish-title" className="font-semibold">
            Finish now?
          </p>
          <p id="finish-text">
            You have answered {answered} of {questions.length}{" "}
            {questions.length === 1 ? "question" : "questions"}. You cannot change your answers
            after you finish.
          </p>
          {problem ? (
            <p role="alert" className="font-medium text-destructive">
              {problem}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void finish()} disabled={finishing}>
              {finishing ? "Finishing" : "Yes, finish"}
            </Button>
            <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
              Keep answering
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PacedItemView({
  item,
  position,
  locked,
  feedback,
  send,
  onSent,
}: {
  item: PacedItem;
  position: number;
  locked: boolean;
  feedback: AnswerFeedback | null;
  send: (payload: unknown) => Promise<unknown>;
  onSent: () => void;
}) {
  if (item.type === "slide") {
    return item.image_url ? (
      // Signed URL from private storage: not for the image optimiser.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={item.image_url}
        alt={item.alt_text ?? `Slide ${position + 1}`}
        className="w-full rounded-md border border-border"
      />
    ) : (
      <p className="py-10 text-center text-muted-foreground">This slide has no image.</p>
    );
  }

  const answerKey = item.answer_key ?? feedback?.answer_key ?? null;
  const isCorrect = item.is_correct ?? feedback?.is_correct ?? null;
  return (
    <div className="space-y-4">
      <Question
        item={{
          ...item,
          // Reuses the presenter-paced question: "open" takes answers and
          // "closed" shows the answer that was sent. The key is shown by
          // Marking below, never through this component.
          status: locked || item.status !== "open" ? "closed" : "open",
          answer_key: null,
          results: null,
        }}
        send={send}
        onSent={onSent}
      />
      {answerKey ? <Marking item={item} answerKey={answerKey} isCorrect={isCorrect} /> : null}
    </div>
  );
}

// The verdict, the correct options and the explanation for one question.
function Marking({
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
