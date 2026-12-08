"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { APP_NAME } from "@lectern/shared";
import { Button } from "@/components/ui/button";
import { ApiError, api, json } from "@/lib/editor/client-api";
import { readAnswerKey, readOptions, readPrompt } from "@/lib/editor/drafts";
import { useSessionSync } from "@/lib/realtime/use-session-sync";
import type {
  ChoiceResults as Results,
  ParticipantItem,
  ParticipantState,
} from "@/lib/session/types";
import { cn } from "@/lib/utils";
import { ChoiceResults } from "./choice-results";

export function ParticipantView({ sessionId, code }: { sessionId: string; code: string }) {
  const { state, error, refresh } = useSessionSync<ParticipantState>({
    sessionId,
    stateUrl: `/api/s/${sessionId}/state`,
  });

  // Fetch the next slide ahead of time so it appears at once.
  useEffect(() => {
    for (const url of state?.preload ?? []) {
      const image = new Image();
      image.src = url;
    }
  }, [state?.preload]);

  if (error?.code === "not_joined") {
    return (
      <Shell>
        <Message title="You are not in this session">
          <Link
            href={`/j/${code}`}
            className="font-medium text-primary underline underline-offset-4"
          >
            Join again
          </Link>
        </Message>
      </Shell>
    );
  }

  if (!state) {
    return (
      <Shell>
        <Message title={error ? "We could not load the session" : "Joining"}>
          {error ? (
            <Button type="button" variant="outline" onClick={refresh}>
              Try again
            </Button>
          ) : null}
        </Message>
      </Shell>
    );
  }

  const { session, item } = state;
  return (
    <Shell title={session.title} position={item ? `${state.position + 1} of ${state.total}` : null}>
      {session.status === "lobby" ? (
        <Message title="You are in">Waiting for the presenter to start.</Message>
      ) : null}
      {session.status === "ended" ? (
        <Message title="This session has ended">Thank you for taking part.</Message>
      ) : null}
      {session.status === "live" && !item ? <Message title="Waiting for the presenter" /> : null}

      {item?.type === "slide" ? (
        item.image_url ? (
          // Signed URL from private storage: not for the image optimiser.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.image_url}
            alt={item.alt_text ?? `Slide ${state.position + 1}`}
            className="w-full rounded-md border border-border"
          />
        ) : (
          <Message title={`Slide ${state.position + 1}`}>Look at the main screen.</Message>
        )
      ) : null}

      {item && (item.type === "mcq" || item.type === "multi") ? (
        <ChoiceQuestion key={item.id} sessionId={sessionId} item={item} onSent={refresh} />
      ) : null}

      {item && item.type !== "slide" && item.type !== "mcq" && item.type !== "multi" ? (
        <div className="space-y-3">
          <p className="text-xl font-medium break-words">{readPrompt(item.content)}</p>
          <p className="text-muted-foreground">Look at the main screen for this question.</p>
        </div>
      ) : null}
    </Shell>
  );
}

function Shell({
  title,
  position,
  children,
}: {
  title?: string | null;
  position?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2 text-sm">
        <span className="min-w-0 truncate font-medium">{title || APP_NAME}</span>
        {position ? (
          <span className="shrink-0 text-muted-foreground tabular-nums">{position}</span>
        ) : null}
      </header>
      <main className="flex flex-1 flex-col gap-4 px-4 py-5">{children}</main>
    </div>
  );
}

function Message({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="my-auto space-y-3 py-10 text-center">
      <p className="text-xl font-semibold">{title}</p>
      {children ? <div className="text-muted-foreground">{children}</div> : null}
    </div>
  );
}

function ChoiceQuestion({
  sessionId,
  item,
  onSent,
}: {
  sessionId: string;
  item: ParticipantItem;
  onSent: () => void;
}) {
  const single = item.type === "mcq";
  const options = readOptions(item.content);
  const sent = (item.my_response as { option_ids?: string[] } | null)?.option_ids ?? null;
  const [selected, setSelected] = useState<string[]>(sent ?? []);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // What this device last sent, so the confirmation shows before the refetch.
  const [justSent, setJustSent] = useState<string[] | null>(null);
  const answered = justSent ?? sent;

  const open = item.status === "open";
  const canChoose = open && (answered === null || item.allow_change);
  const changed =
    answered === null ||
    answered.length !== selected.length ||
    answered.some((id) => !selected.includes(id));

  const toggle = (id: string) => {
    setProblem(null);
    setSelected((current) =>
      single
        ? [id]
        : current.includes(id)
          ? current.filter((other) => other !== id)
          : [...current, id],
    );
  };

  const send = async () => {
    setSending(true);
    setProblem(null);
    try {
      await api(
        `/api/s/${sessionId}/responses`,
        json("POST", { session_item_id: item.id, payload: { option_ids: selected } }),
      );
      setJustSent(selected);
    } catch (error) {
      setProblem(
        error instanceof ApiError ? error.message : "Your answer was not sent. Try again.",
      );
    } finally {
      setSending(false);
      onSent();
    }
  };

  if (item.status === "revealed") {
    const { correctIds, explanation } = readAnswerKey(item.answer_key);
    const gotIt =
      answered !== null &&
      correctIds.length > 0 &&
      correctIds.length === answered.length &&
      correctIds.every((id) => answered.includes(id));
    return (
      <div className="space-y-4">
        <p className="text-xl font-medium break-words">{readPrompt(item.content)}</p>
        {correctIds.length > 0 && answered !== null ? (
          <p
            role="status"
            className={cn("font-semibold", gotIt ? "text-success" : "text-destructive")}
          >
            {gotIt ? "You got it right." : "Not quite."}
          </p>
        ) : null}
        <ChoiceResults
          options={options}
          results={item.results as Results | null}
          correctIds={correctIds}
          myIds={answered}
        />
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
    <div className="space-y-4">
      <p className="text-xl font-medium break-words">{readPrompt(item.content)}</p>
      {!single ? <p className="text-sm text-muted-foreground">Choose all that apply.</p> : null}

      <div role={single ? "radiogroup" : "group"} aria-label="Options" className="space-y-2">
        {options.map((option) => {
          const chosen = selected.includes(option.id);
          return (
            <button
              key={option.id}
              type="button"
              role={single ? "radio" : "checkbox"}
              aria-checked={chosen}
              disabled={!canChoose || sending}
              onClick={() => toggle(option.id)}
              className={cn(
                "flex min-h-12 w-full items-center gap-3 rounded-md border px-3 py-2 text-left text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-70",
                chosen ? "border-primary bg-primary/10 font-medium" : "border-input",
              )}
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
          {canChoose ? (
            <Button
              type="button"
              className="w-full"
              disabled={sending || selected.length === 0 || !changed}
              onClick={() => void send()}
            >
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
    </div>
  );
}
