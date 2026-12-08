import Link from "next/link";

export default function DeckNotFound() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-3 px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Deck not found</h1>
      <p className="text-muted-foreground">It may have been archived, or the link is wrong.</p>
      <Link href="/app" className="font-medium text-primary underline underline-offset-4">
        Back to your decks
      </Link>
    </div>
  );
}
