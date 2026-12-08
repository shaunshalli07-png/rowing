"use client";

import { useState } from "react";
import { readPrompt } from "@/lib/editor/drafts";
import type { PresenterState } from "@/lib/session/types";
import { ItemResultsView } from "./results";
import { JoinDetails } from "./join-details";
import { QrCode } from "./qr-code";
import { usePresenterKeys } from "./use-presenter-keys";
import { usePresenterSession } from "./use-presenter-session";

type Props = { sessionId: string; initialState: PresenterState; joinUrl: string; joinHost: string };

// The projector view: full bleed, no visible controls. It follows the console
// and also handles the keys itself, because this window often has focus.
export function Screen({ sessionId, initialState, joinUrl, joinHost }: Props) {
  const { state, act, results } = usePresenterSession(sessionId, initialState);
  const [badge, setBadge] = useState(true);
  const { session, item } = state;
  const paced = session.mode === "student_paced";
  const running = session.status === "live";
  // "live" here means the presenter is leading, item by item.
  const live = running && !paced;

  usePresenterKeys({
    act: (action) => void act(action),
    toggleJoinBadge: () => setBadge((shown) => !shown),
    enabled: live,
  });

  // "on-dark" swaps in the lighter colour tokens from globals.css.
  return (
    <main className="relative flex h-dvh w-full items-center justify-center overflow-hidden bg-black text-white on-dark">
      {session.status === "lobby" ? (
        <JoinDetails code={session.join_code} joinUrl={joinUrl} joinHost={joinHost} tone="dark" />
      ) : null}

      {/* Self-paced: there is no shared item, so the screen keeps showing how to join. */}
      {running && paced ? (
        <div className="space-y-8 text-center">
          <JoinDetails code={session.join_code} joinUrl={joinUrl} joinHost={joinHost} tone="dark" />
          <p className="text-2xl">Answer the questions on your phone, at your own pace.</p>
        </div>
      ) : null}

      {session.status === "ended" ? <p className="text-4xl font-semibold">Session ended</p> : null}

      {live && item?.type === "slide" ? (
        item.image_url ? (
          // Signed URL from private storage: not for the image optimiser.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.image_url}
            alt={item.alt_text ?? `Slide ${state.position + 1}`}
            className="h-full w-full object-contain"
          />
        ) : (
          <p className="text-2xl text-white/70">This slide has no image.</p>
        )
      ) : null}

      {live && item && item.type !== "slide" ? (
        <div className="w-full max-w-5xl space-y-8 px-10 [--color-background:#171717] [--color-border:#404040] [--color-muted:#262626] [--color-muted-foreground:#b3b3b3] [--color-primary:#93b4ff] [--color-success:#4ade80]">
          <h1 className="text-4xl leading-tight font-semibold break-words lg:text-5xl">
            {readPrompt(item.content)}
          </h1>
          <ItemResultsView
            size="large"
            type={item.type}
            content={item.content}
            results={results}
            showResults={session.results_on_screen}
            answerKey={item.status === "revealed" ? item.answer_key : null}
          />
          <p className="text-xl text-white/70">
            {item.status === "open"
              ? "Answer on your phone now."
              : item.status === "pending"
                ? "This question is not open yet."
                : item.status === "closed"
                  ? "Answers closed."
                  : "Answer revealed."}
          </p>
        </div>
      ) : null}

      {badge && live ? (
        <div className="absolute right-4 bottom-4 flex items-center gap-3 rounded-lg bg-white p-2 text-black shadow-lg">
          <QrCode value={joinUrl} className="size-20" />
          <div className="pr-2 text-sm leading-tight">
            <p>{joinHost}/join</p>
            <p className="text-2xl font-bold tracking-wider tabular-nums" data-testid="badge-code">
              {session.join_code.slice(0, 3)} {session.join_code.slice(3)}
            </p>
          </div>
        </div>
      ) : null}
    </main>
  );
}
