import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DeckEditor } from "@/components/editor/deck-editor";
import { isUuid } from "@/lib/api/http";
import { requireUser } from "@/lib/auth";
import { loadDeckForEditor } from "@/lib/decks/load";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Edit deck" };

async function Editor({ params }: Pick<PageProps<"/app/decks/[id]">, "params">) {
  await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const data = await loadDeckForEditor(await createClient(), id);
  if (!data) notFound();

  return <DeckEditor deck={data.deck} initialItems={data.items} initialJobs={data.jobs} />;
}

export default function DeckEditorPage({ params }: PageProps<"/app/decks/[id]">) {
  return (
    <Suspense fallback={<p className="p-8 text-muted-foreground">Loading the deck</p>}>
      <Editor params={params} />
    </Suspense>
  );
}
