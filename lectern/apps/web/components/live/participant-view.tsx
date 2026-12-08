"use client";

import Link from "next/link";
import { useEffect } from "react";
import { APP_NAME } from "@lectern/shared";
import { Button } from "@/components/ui/button";
import { api, json } from "@/lib/editor/client-api";
import { useSessionSync } from "@/lib/realtime/use-session-sync";
import type { ParticipantState } from "@/lib/session/types";
import { PacedView } from "./paced-view";
import { Question } from "./question";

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
  if (session.mode === "student_paced" && session.status !== "lobby") {
    return (
      <Shell title={session.title}>
        <PacedView sessionId={sessionId} version={state.v} />
      </Shell>
    );
  }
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

      {item && item.type !== "slide" ? (
        <Question
          key={item.id}
          item={item}
          send={async (payload) => {
            const reply = await api<{ payload: unknown }>(
              `/api/s/${sessionId}/responses`,
              json("POST", { session_item_id: item.id, payload }),
            );
            return reply.payload;
          }}
          onSent={refresh}
        />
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
