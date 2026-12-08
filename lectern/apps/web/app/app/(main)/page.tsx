import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArchiveDeckButton, NewDeckButton, PresentButton } from "@/components/decks/deck-actions";
import { DeleteSessionButton } from "@/components/report/delete-session-button";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { listDecks } from "@/lib/decks/load";
import type { DeckSummary } from "@/lib/decks/types";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Your decks" };

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

async function DeckList() {
  await requireUser();
  let decks: DeckSummary[];
  try {
    decks = await listDecks(await createClient());
  } catch (error) {
    console.error(error);
    return (
      <p role="alert" className="text-destructive">
        We could not load your decks. Refresh the page to try again.
      </p>
    );
  }

  if (decks.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-border p-8 text-center">
        <p className="font-medium">No decks yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          A deck holds your slides and questions in one ordered list. Create one to start.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {decks.map((deck) => (
        <li
          key={deck.id}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4"
        >
          <div className="min-w-0">
            <p className="truncate font-medium">{deck.title}</p>
            <p className="text-sm text-muted-foreground">
              {count(deck.slide_count, "slide")}, {count(deck.question_count, "question")}. Edited{" "}
              {dateFormat.format(new Date(deck.updated_at))}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <PresentButton deckId={deck.id} title={deck.title} />
            <Link
              href={`/app/decks/${deck.id}`}
              className={buttonVariants({ variant: "outline" })}
              aria-label={`Edit ${deck.title}`}
            >
              Edit
            </Link>
            <ArchiveDeckButton deckId={deck.id} title={deck.title} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const STATUS_TEXT: Record<string, string> = {
  lobby: "Waiting to start",
  live: "Live",
  ended: "Ended",
};

// The most recent sessions, with the way back to each console or report.
async function SessionList() {
  await requireUser();
  const supabase = await createClient();
  const { data: sessions, error } = await supabase
    .from("sessions")
    .select("id, title, status, mode, created_at, participants(count)")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    console.error("Loading sessions failed:", error.message);
    return (
      <p role="alert" className="text-destructive">
        We could not load your sessions. Refresh the page to try again.
      </p>
    );
  }
  if (sessions.length === 0) {
    return (
      <p className="text-muted-foreground">No sessions yet. Press Present on a deck to run one.</p>
    );
  }

  return (
    <ul className="divide-y divide-border rounded-md border border-border" data-testid="sessions">
      {sessions.map((session) => {
        const title = session.title ?? "Session";
        const joined = session.participants[0]?.count ?? 0;
        return (
          <li
            key={session.id}
            data-session={session.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{title}</p>
              <p className="text-sm text-muted-foreground">
                {STATUS_TEXT[session.status] ?? session.status}.{" "}
                {session.mode === "student_paced" ? "Self-paced. " : ""}
                {count(joined, "participant")}. {dateFormat.format(new Date(session.created_at))}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {session.status !== "ended" ? (
                <Link
                  href={`/app/sessions/${session.id}/console`}
                  className={buttonVariants({ variant: "outline" })}
                  aria-label={`Open the console for ${title}`}
                >
                  Console
                </Link>
              ) : null}
              <Link
                href={`/app/sessions/${session.id}/report`}
                className={buttonVariants({ variant: "outline" })}
                aria-label={`Open the report for ${title}`}
              >
                Report
              </Link>
              <DeleteSessionButton sessionId={session.id} title={title} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function DeckListPage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
      <div className="flex items-start justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Your decks</h1>
        <NewDeckButton />
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading your decks</p>}>
        <DeckList />
      </Suspense>
      <h2 className="pt-4 text-xl font-semibold tracking-tight">Recent sessions</h2>
      <Suspense fallback={<p className="text-muted-foreground">Loading your sessions</p>}>
        <SessionList />
      </Suspense>
    </div>
  );
}
