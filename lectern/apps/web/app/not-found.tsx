import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-12 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-muted-foreground">
        The page may have been moved or deleted, or the address may be wrong.
      </p>
      <p className="flex justify-center gap-6">
        <Link href="/join" className="font-medium text-primary underline underline-offset-4">
          Join a session
        </Link>
        <Link href="/app" className="font-medium text-primary underline underline-offset-4">
          Your decks
        </Link>
      </p>
    </main>
  );
}
