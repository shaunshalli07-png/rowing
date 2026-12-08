"use client";

import Link from "next/link";
import { useState } from "react";
import { ITEM_TYPE_LABELS } from "@lectern/shared";
import { Button } from "@/components/ui/button";
import { readPrompt } from "@/lib/editor/drafts";
import type { PresenterState } from "@/lib/session/types";
import { ItemResultsView } from "./results";
import { JoinDetails } from "./join-details";
import { ProgressGrid } from "./progress-grid";
import { usePresenterKeys } from "./use-presenter-keys";
import { usePresenterSession } from "./use-presenter-session";

type Props = { sessionId: string; initialState: PresenterState; joinUrl: string; joinHost: string };

export function Console({ sessionId, initialState, joinUrl, joinHost }: Props) {
  const {
    state,
    act,
    moderate,
    problem,
    dismissProblem,
    results,
    responseCount,
    participantCount,
    lostCount,
  } = usePresenterSession(sessionId, initialState, "console");
  const [busy, setBusy] = useState(false);
  const { session, item } = state;
  const live = session.status === "live";
  const paced = session.mode === "student_paced";

  usePresenterKeys({ act: (action) => void act(action), enabled: live && !paced });

  const run = async (action: Parameters<typeof act>[0]) => {
    setBusy(true);
    await act(action);
    setBusy(false);
  };

  const end = () => {
    const warning = paced
      ? "End this activity? Everyone's answers will be locked."
      : "End this session? Participants will not be able to answer any more.";
    if (window.confirm(warning)) {
      void run("end");
    }
  };

  const openScreen = () =>
    window.open(`/app/sessions/${sessionId}/screen`, `lectern-screen-${sessionId}`, "noopener");

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-4 px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight">
            {session.title ?? "Session"}
          </h1>
          <p className="text-sm text-muted-foreground" data-testid="session-summary">
            {session.status === "lobby" ? "Waiting to start" : live ? "Live" : "Ended"}. Join code{" "}
            <span className="font-medium tabular-nums">{session.join_code}</span>.{" "}
            <span data-testid="participant-count">{participantCount}</span>{" "}
            {participantCount === 1 ? "participant" : "participants"}.
          </p>
        </div>
        {session.status !== "ended" ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={openScreen}>
              Open projector view
            </Button>
            <Button type="button" variant="outline" className="text-destructive" onClick={end}>
              {paced ? "End activity" : "End session"}
            </Button>
          </div>
        ) : null}
      </div>

      {problem ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-4 rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          <span>{problem}</span>
          <button type="button" className="font-medium underline" onClick={dismissProblem}>
            Dismiss
          </button>
        </div>
      ) : null}

      {session.status === "lobby" ? (
        <section className="grid flex-1 place-items-center rounded-md border border-border p-6">
          <div className="space-y-6 text-center">
            <JoinDetails code={session.join_code} joinUrl={joinUrl} joinHost={joinHost} />
            <p className="text-muted-foreground">
              {participantCount === 0
                ? "Nobody has joined yet."
                : `${participantCount} ${participantCount === 1 ? "person has" : "people have"} joined.`}
            </p>
            {paced ? (
              <p className="text-muted-foreground">
                When you start, everyone works through the questions at their own pace.
              </p>
            ) : null}
            <Button type="button" onClick={() => void run("start")} disabled={busy}>
              Start session
            </Button>
          </div>
        </section>
      ) : null}

      {session.status === "ended" ? (
        <section
          className={
            paced
              ? "rounded-md border border-border p-6"
              : "grid flex-1 place-items-center rounded-md border border-border p-6"
          }
        >
          <div className="space-y-3 text-center">
            <p className="text-lg font-medium">This session has ended</p>
            <p className="text-muted-foreground">The join code has been released.</p>
            <p className="flex flex-wrap justify-center gap-x-6 gap-y-2">
              <Link
                href={`/app/sessions/${sessionId}/report`}
                className="font-medium text-primary underline underline-offset-4"
              >
                Open the report
              </Link>
              <Link href="/app" className="font-medium text-primary underline underline-offset-4">
                Back to your decks
              </Link>
            </p>
          </div>
        </section>
      ) : null}

      {paced && session.status !== "lobby" ? (
        <section aria-label="Progress" className="space-y-3">
          <h2 className="text-lg font-medium">Progress</h2>
          <ProgressGrid sessionId={sessionId} running={live} />
        </section>
      ) : null}

      {live && item && !paced ? (
        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section aria-label="Current item" className="flex min-h-0 flex-col gap-3">
            <div className="flex flex-1 items-center justify-center rounded-md border border-border bg-muted p-4">
              {item.type === "slide" ? (
                item.image_url ? (
                  // Signed URL from private storage: not for the image optimiser.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.image_url}
                    alt={item.alt_text ?? `Slide ${state.position + 1}`}
                    className="max-h-[60vh] w-full object-contain"
                  />
                ) : (
                  <p className="text-muted-foreground">This slide has no image.</p>
                )
              ) : (
                <div className="w-full max-w-2xl space-y-4 rounded-md bg-background p-5">
                  <p className="text-sm text-muted-foreground">
                    {ITEM_TYPE_LABELS[item.type]}. <ItemStatusText status={item.status} />
                  </p>
                  <p className="text-xl font-medium break-words">{readPrompt(item.content)}</p>
                  <ItemResultsView
                    type={item.type}
                    content={item.content}
                    results={results}
                    answerKey={item.answer_key}
                    onModerate={(target, hidden) => void moderate(item.id, target, hidden)}
                  />
                  <p className="text-sm text-muted-foreground">
                    <span data-testid="response-count">{responseCount}</span> of {participantCount}{" "}
                    answered.
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void run("prev")}
                disabled={busy || state.position === 0}
              >
                Previous
              </Button>
              <Button
                type="button"
                onClick={() => void run("next")}
                disabled={busy || state.position >= state.total - 1}
              >
                Next
              </Button>
              <span
                className="px-2 text-sm text-muted-foreground tabular-nums"
                data-testid="position"
              >
                {state.position + 1} of {state.total}
              </span>
              {item.type === "slide" ? (
                <span className="ml-auto text-sm" role="status">
                  <span className="font-semibold tabular-nums" data-testid="lost-count">
                    {lostCount}
                  </span>{" "}
                  {lostCount === 1 ? "person is" : "people are"} lost on this slide
                </span>
              ) : null}

              {item.type !== "slide" ? (
                <span className="ml-auto flex flex-wrap gap-2">
                  {item.status === "pending" ? (
                    <Button type="button" variant="outline" onClick={() => void run("open")}>
                      Open
                    </Button>
                  ) : null}
                  {item.status === "open" ? (
                    <Button type="button" variant="outline" onClick={() => void run("close")}>
                      Close
                    </Button>
                  ) : null}
                  {item.status === "closed" ? (
                    <Button type="button" variant="outline" onClick={() => void run("open")}>
                      Reopen
                    </Button>
                  ) : null}
                  {item.status === "open" || item.status === "closed" ? (
                    <Button type="button" variant="outline" onClick={() => void run("reveal")}>
                      Reveal
                    </Button>
                  ) : null}
                </span>
              ) : null}
            </div>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={session.results_on_screen}
                onChange={() => void run("toggle_results_on_screen")}
              />
              Show results on the projector
            </label>
          </section>

          <aside className="space-y-4">
            <section aria-label="Next item" className="rounded-md border border-border p-3">
              <h2 className="text-sm font-medium text-muted-foreground">Next</h2>
              {state.next ? (
                state.next.type === "slide" && state.next.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={state.next.image_url}
                    alt="Next slide"
                    className="mt-2 w-full rounded-sm border border-border"
                  />
                ) : (
                  <p className="mt-2 text-sm">
                    <span className="text-muted-foreground">
                      {ITEM_TYPE_LABELS[state.next.type]}:{" "}
                    </span>
                    {readPrompt(state.next.content) || "Slide"}
                  </p>
                )
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">This is the last item.</p>
              )}
            </section>
            <section aria-label="Speaker notes" className="rounded-md border border-border p-3">
              <h2 className="text-sm font-medium text-muted-foreground">Speaker notes</h2>
              <p className="mt-2 text-sm whitespace-pre-wrap">
                {item.speaker_notes?.trim() || "No notes for this item."}
              </p>
            </section>
            <p className="text-xs text-muted-foreground">
              Keys: arrows, Space or Page Up and Down to move. C close, R reveal, H results on
              screen, F full screen.
            </p>
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function ItemStatusText({ status }: { status: string }) {
  const text: Record<string, string> = {
    pending: "Not open yet",
    open: "Open for answers",
    closed: "Closed",
    revealed: "Answer revealed",
  };
  return <span data-testid="item-status">{text[status] ?? status}</span>;
}
