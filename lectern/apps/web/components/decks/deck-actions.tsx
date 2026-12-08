"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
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

type SessionOptions = {
  mode: "presenter_paced" | "student_paced";
  identity_mode: "anonymous" | "named";
  instant_feedback: boolean;
};

// Starts a session with choices: who sets the pace, and whether people give
// a name. The plain Present button uses the defaults without asking.
export function PresentOptionsButton({ deckId, disabled = false }: PresentProps) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [options, setOptions] = useState<SessionOptions>({
    mode: "presenter_paced",
    identity_mode: "anonymous",
    instant_feedback: false,
  });
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (patch: Partial<SessionOptions>) =>
    setOptions((current) => ({ ...current, ...patch }));

  const start = async () => {
    setPending(true);
    setProblem(null);
    try {
      const { session } = await api<{ session: { id: string } }>(
        `/api/decks/${deckId}/sessions`,
        json("POST", options),
      );
      router.push(`/app/sessions/${session.id}/console`);
    } catch (caught) {
      setProblem(caught instanceof ApiError ? caught.message : "Could not start a session.");
      setPending(false);
    }
  };

  const radio = "flex min-h-11 items-start gap-3 py-1";
  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => dialog.current?.showModal()}
        disabled={disabled}
      >
        Session options
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-full max-w-md rounded-lg border border-border bg-background p-5 text-foreground backdrop:bg-black/50"
      >
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            void start();
          }}
        >
          <h2 id={titleId} className="text-lg font-semibold">
            Session options
          </h2>

          <fieldset>
            <legend className="font-medium">Who sets the pace?</legend>
            <label className={radio}>
              <input
                type="radio"
                name="mode"
                className="mt-1 size-5 accent-primary"
                checked={options.mode === "presenter_paced"}
                onChange={() => set({ mode: "presenter_paced", instant_feedback: false })}
              />
              <span>I do. Everyone sees the item I am showing.</span>
            </label>
            <label className={radio}>
              <input
                type="radio"
                name="mode"
                className="mt-1 size-5 accent-primary"
                checked={options.mode === "student_paced"}
                onChange={() => set({ mode: "student_paced" })}
              />
              <span>Each person does. They work through the questions on their own.</span>
            </label>
          </fieldset>

          <fieldset>
            <legend className="font-medium">Names</legend>
            <label className={radio}>
              <input
                type="radio"
                name="identity"
                className="mt-1 size-5 accent-primary"
                checked={options.identity_mode === "anonymous"}
                onChange={() => set({ identity_mode: "anonymous" })}
              />
              <span>Anonymous. Nobody is asked for a name.</span>
            </label>
            <label className={radio}>
              <input
                type="radio"
                name="identity"
                className="mt-1 size-5 accent-primary"
                checked={options.identity_mode === "named"}
                onChange={() => set({ identity_mode: "named" })}
              />
              <span>Named. Each person enters a name when they join.</span>
            </label>
          </fieldset>

          {options.mode === "student_paced" ? (
            <label className={radio}>
              <input
                type="checkbox"
                className="mt-1 size-5 accent-primary"
                checked={options.instant_feedback}
                onChange={(event) => set({ instant_feedback: event.target.checked })}
              />
              <span>
                Show each person the right answer as soon as they answer. They cannot then change
                that answer.
              </span>
            </label>
          ) : null}

          {problem ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {problem}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => dialog.current?.close()}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Starting" : "Start session"}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
