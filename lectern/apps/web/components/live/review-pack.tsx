"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { APP_NAME, ITEM_TYPE_LABELS } from "@lectern/shared";
import { Button } from "@/components/ui/button";
import { ApiError, api, json } from "@/lib/editor/client-api";
import { readPrompt } from "@/lib/editor/drafts";
import { answerText } from "@/lib/session/answer-text";
import type { PacedState } from "@/lib/session/types";
import { Marking } from "./marking";

// The token from a review link, if this page was opened with one. It sits in
// the fragment (#t=...), which the browser never sends to a server by itself.
const tokenFromFragment = (): string | null => {
  const match = /^#t=([A-Za-z0-9_-]{20,100})$/.exec(window.location.hash);
  return match?.[1] ?? null;
};

// One participant's review pack: every slide and question of an ended
// session, with their own answers, the correct answers and explanations.
export function ReviewPack({ sessionId }: { sessionId: string }) {
  const [pack, setPack] = useState<PacedState | null>(null);
  const [problem, setProblem] = useState<ApiError | "failed" | null>(null);
  const [byLink, setByLink] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [linkProblem, setLinkProblem] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const token = tokenFromFragment();
    api<PacedState>(`/api/s/${sessionId}/review`, {
      headers: token ? { "x-review-token": token } : undefined,
    })
      .then((reply) => {
        if (cancelled) return;
        setPack(reply);
        setByLink(token !== null);
      })
      .catch((error: unknown) => {
        if (!cancelled) setProblem(error instanceof ApiError ? error : "failed");
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const makeLink = async () => {
    setLinkProblem(false);
    try {
      const reply = await api<{ path: string }>(
        `/api/s/${sessionId}/review-link`,
        json("POST", {}),
      );
      setLink(`${window.location.origin}${reply.path}`);
    } catch {
      setLinkProblem(true);
    }
  };

  if (!pack) {
    const title =
      problem === null
        ? "Loading your review pack"
        : problem !== "failed" && problem.code === "session_not_ended"
          ? "This session has not ended yet"
          : problem !== "failed" && problem.code === "not_joined"
            ? "This review pack is not available here"
            : "We could not load your review pack";
    const detail =
      problem === null
        ? null
        : problem !== "failed" && problem.code === "session_not_ended"
          ? "Your review pack opens when the presenter ends the session."
          : problem !== "failed" && problem.code === "not_joined"
            ? "Open it on the device you used in the session, or with the link you saved."
            : "It may have been deleted. Try again later.";
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-3 px-4 py-12 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {detail ? <p className="text-muted-foreground">{detail}</p> : null}
        {problem ? (
          <Link href="/join" className="font-medium text-primary underline underline-offset-4">
            Join a session
          </Link>
        ) : null}
      </main>
    );
  }

  const questions = pack.items.filter((item) => item.type !== "slide");
  const answered = questions.filter((item) => item.my_response !== null).length;
  const marked = questions.filter((item) => item.is_correct !== null);
  const correct = marked.filter((item) => item.is_correct).length;

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 py-6">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">{APP_NAME} review pack</p>
        <h1 className="text-2xl font-semibold tracking-tight break-words">
          {pack.session.title ?? "Session"}
        </h1>
        <p data-testid="review-summary">
          You answered {answered} of {questions.length}{" "}
          {questions.length === 1 ? "question" : "questions"}
          {marked.length > 0
            ? ` and got ${correct} of ${marked.length} marked answers right.`
            : "."}
        </p>
      </header>

      {!byLink ? (
        <section className="space-y-2 rounded-md border border-border p-3">
          <p className="text-sm">
            This page works on this device for a day. To come back later, or on another device, save
            a link.
          </p>
          {link ? (
            <p className="text-sm break-all" data-testid="review-link">
              {link}
            </p>
          ) : (
            <Button type="button" variant="outline" onClick={() => void makeLink()}>
              Get a link to this page
            </Button>
          )}
          {link ? (
            <p className="text-sm text-muted-foreground">
              Anyone with this link can see your answers, so keep it to yourself.
            </p>
          ) : null}
          {linkProblem ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              We could not make a link. Try again.
            </p>
          ) : null}
        </section>
      ) : null}

      <ol className="space-y-5">
        {pack.items.map((item) => (
          <li key={item.id} data-position={item.position} className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Item {item.position + 1}. {ITEM_TYPE_LABELS[item.type]}
            </p>
            {item.type === "slide" ? (
              item.image_url ? (
                // Signed URL from private storage: not for the image optimiser.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.image_url}
                  alt={item.alt_text ?? `Slide ${item.position + 1}`}
                  loading="lazy"
                  className="w-full rounded-md border border-border"
                />
              ) : (
                <p className="text-muted-foreground">This slide has no image.</p>
              )
            ) : (
              <div className="space-y-2 rounded-md border border-border p-3">
                <h2 className="text-lg font-medium break-words">{readPrompt(item.content)}</h2>
                <p className="break-words whitespace-pre-wrap">
                  <span className="font-medium">Your answer: </span>
                  {item.my_response === null
                    ? "you did not answer."
                    : answerText(item.type, item.content, item.my_response)}
                </p>
                {item.answer_key ? (
                  <Marking item={item} answerKey={item.answer_key} isCorrect={item.is_correct} />
                ) : null}
              </div>
            )}
          </li>
        ))}
      </ol>
    </main>
  );
}
