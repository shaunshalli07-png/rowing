"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError, api, json } from "@/lib/editor/client-api";

export function NewDeckButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setPending(true);
    setError(null);
    try {
      const { deck } = await api<{ deck: { id: string } }>("/api/decks", json("POST", {}));
      router.push(`/app/decks/${deck.id}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not create the deck.");
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" onClick={create} disabled={pending}>
        {pending ? "Creating" : "New deck"}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ArchiveDeckButton({ deckId, title }: { deckId: string; title: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const archive = async () => {
    if (!window.confirm(`Archive "${title}"? It will leave your deck list.`)) return;
    setPending(true);
    try {
      await api(`/api/decks/${deckId}`, { method: "DELETE" });
      router.refresh();
    } catch (caught) {
      window.alert(caught instanceof ApiError ? caught.message : "Could not archive the deck.");
    } finally {
      setPending(false);
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      onClick={archive}
      disabled={pending}
      aria-label={`Archive ${title}`}
    >
      Archive
    </Button>
  );
}

type PresentProps = { deckId: string; title?: string; disabled?: boolean };

export function PresentButton({ deckId, title, disabled = false }: PresentProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const present = async () => {
    setPending(true);
    try {
      const { session } = await api<{ session: { id: string } }>(
        `/api/decks/${deckId}/sessions`,
        json("POST", {}),
      );
      router.push(`/app/sessions/${session.id}/console`);
    } catch (caught) {
      window.alert(caught instanceof ApiError ? caught.message : "Could not start a session.");
      setPending(false);
    }
  };

  return (
    <Button
      type="button"
      onClick={present}
      disabled={pending || disabled}
      aria-label={title ? `Present ${title}` : undefined}
    >
      {pending ? "Starting" : "Present"}
    </Button>
  );
}
