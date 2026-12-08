import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Your decks" };

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

async function DeckList() {
  await requireUser();
  const supabase = await createClient();
  const { data: decks, error } = await supabase
    .from("decks")
    .select("id, title, updated_at")
    .is("archived_at", null)
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("Deck list failed:", error.message);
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
          A deck holds your slides and questions in one ordered list.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {decks.map((deck) => (
        <li key={deck.id} className="flex items-center justify-between gap-4 p-4">
          <span className="min-w-0 truncate font-medium">{deck.title}</span>
          <span className="shrink-0 text-sm text-muted-foreground">
            Edited {dateFormat.format(new Date(deck.updated_at))}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function DeckListPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Your decks</h1>
      <Suspense fallback={<p className="text-muted-foreground">Loading your decks</p>}>
        <DeckList />
      </Suspense>
    </div>
  );
}
