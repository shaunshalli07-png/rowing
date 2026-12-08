"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ITEM_TYPE_LABELS,
  defaultQuestion,
  IMAGE_UPLOAD_MIME_TYPES,
  insertAt,
  moveItem,
  slideFileKind,
  validateItem,
  withDensePositions,
  type ItemIssue,
  type QuestionType,
} from "@lectern/shared";
import { PresentButton, PresentOptionsButton } from "@/components/decks/deck-actions";
import { FLATTENED_NOTICE, slideFileProblem } from "@/lib/conversions/messages";
import { MAX_ACTIVE_CONVERSIONS_PER_DECK, type ConversionJob } from "@/lib/conversions/types";
import { uploadOriginal } from "@/lib/editor/upload-original";
import { ItemPreview } from "@/components/items/item-preview";
import { Input } from "@/components/ui/input";
import type { EditorDeck, EditorItem } from "@/lib/decks/types";
import { ApiError, api, json } from "@/lib/editor/client-api";
import { newOptionId } from "@/lib/editor/drafts";
import { ItemStrip, type StripEntry } from "./item-strip";
import { PropertiesPanel, type ItemPatch } from "./properties-panel";

const AUTOSAVE_DELAY_MS = 600;
const TITLE_KEY = "deck-title";

const POLL_CONVERSION_MS = 2000;
const FLATTENED_SEEN_KEY = "lectern.flattened-notice-seen";
const IMAGE_NAME = /\.(png|jpe?g|webp)$/i;

const isImage = (file: File) =>
  (IMAGE_UPLOAD_MIME_TYPES as readonly string[]).includes(file.type) || IMAGE_NAME.test(file.name);

const blankEntry = (id: string, pending: string, conversion = false): StripEntry => ({
  id,
  pending,
  ...(conversion ? { conversion } : {}),
  position: 0,
  type: "slide",
  content: {},
  answer_key: null,
  settings: {},
  extracted_text: null,
  speaker_notes: null,
  width: null,
  height: null,
  image_url: null,
  thumb_url: null,
});

const conversionLabel = (job: Pick<ConversionJob, "status" | "original_name">) =>
  `${job.status === "queued" ? "Waiting to convert" : "Converting"} ${job.original_name ?? "slides"}`;

const jobEntryId = (jobId: string) => `pending-job-${jobId}`;

// Files still converting when the page loads get their placeholders back.
function withJobPlaceholders(items: EditorItem[], jobs: ConversionJob[]): StripEntry[] {
  let entries: StripEntry[] = items;
  // Later jobs first, so that earlier ones end up in front at the same position.
  for (const job of [...jobs].reverse()) {
    const at = Math.min(job.insert_at_position ?? items.length, items.length);
    const index = entries.findIndex((entry) => !entry.pending && entry.position >= at);
    entries = insertAt(
      entries,
      index === -1 ? entries.length : index,
      blankEntry(jobEntryId(job.id), conversionLabel(job), true),
    );
  }
  return entries;
}

type Props = { deck: EditorDeck; initialItems: EditorItem[]; initialJobs?: ConversionJob[] };

export function DeckEditor({ deck, initialItems, initialJobs = [] }: Props) {
  // The list lives in a ref as well as in state, so that queued operations
  // always read the latest order rather than a stale render.
  const [initialEntries] = useState(() => withJobPlaceholders(initialItems, initialJobs));
  const entriesRef = useRef<StripEntry[]>(initialEntries);
  const [entries, setEntries] = useState<StripEntry[]>(initialEntries);
  const apply = useCallback((update: (current: StripEntry[]) => StripEntry[]) => {
    entriesRef.current = withDensePositions(update(entriesRef.current));
    setEntries(entriesRef.current);
  }, []);

  const [selectedId, setSelectedId] = useState<string | null>(initialItems[0]?.id ?? null);
  const [title, setTitle] = useState(deck.title);
  const titleRef = useRef(deck.title);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [issues, setIssues] = useState<Record<string, ItemIssue[]>>({});
  // Keys with unsaved edits or a save in flight: item ids, the title, "structure".
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Last version of each item the server confirmed. Used to roll back.
  const saved = useRef(new Map(initialItems.map((item) => [item.id, item])));
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const revisions = useRef(new Map<string, number>());
  const queue = useRef<Promise<void>>(Promise.resolve());

  const markBusy = useCallback((key: string, on: boolean) => {
    setBusy((current) => {
      if (current.has(key) === on) return current;
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const report = useCallback((error: unknown, fallback: string) => {
    setProblem(error instanceof ApiError ? error.message : fallback);
  }, []);

  // ---- Autosave of item fields ----

  const saveItem = useCallback(
    async (id: string) => {
      timers.current.delete(id);
      const item = entriesRef.current.find((entry) => entry.id === id);
      if (!item || item.pending) return markBusy(id, false);

      const validation = validateItem(item);
      if (!validation.ok) {
        setIssues((current) => ({ ...current, [id]: validation.issues }));
        return markBusy(id, false);
      }
      setIssues((current) => {
        if (!current[id]) return current;
        const next = { ...current };
        delete next[id];
        return next;
      });

      const revision = revisions.current.get(id) ?? 0;
      try {
        await api(`/api/items/${id}`, {
          ...json("PATCH", {
            content: item.content,
            answer_key: item.answer_key,
            settings: item.settings,
            extracted_text: item.extracted_text,
            speaker_notes: item.speaker_notes,
          }),
        });
        saved.current.set(id, item);
      } catch (error) {
        if (error instanceof ApiError && error.code === "invalid_item") {
          setIssues((current) => ({ ...current, [id]: error.issues }));
        } else if ((revisions.current.get(id) ?? 0) === revision) {
          // Roll back to the last version the server confirmed.
          const previous = saved.current.get(id);
          if (previous) {
            apply((current) => current.map((entry) => (entry.id === id ? previous : entry)));
          }
          report(error, "Could not save.");
          setProblem((message) => `${message} Your last change was undone.`);
        }
      } finally {
        // A newer edit has its own timer and will clear the flag when it lands.
        if (!timers.current.has(id)) markBusy(id, false);
      }
    },
    [apply, markBusy, report],
  );

  const changeItem = useCallback(
    (id: string, patch: ItemPatch) => {
      apply((current) =>
        current.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
      );
      revisions.current.set(id, (revisions.current.get(id) ?? 0) + 1);
      markBusy(id, true);
      clearTimeout(timers.current.get(id));
      timers.current.set(
        id,
        setTimeout(() => void saveItem(id), AUTOSAVE_DELAY_MS),
      );
    },
    [apply, markBusy, saveItem],
  );

  // ---- Autosave of the title ----

  const saveTitle = useCallback(async () => {
    timers.current.delete(TITLE_KEY);
    const value = titleRef.current.trim();
    if (!value) {
      setTitleError("Give the deck a title.");
      return markBusy(TITLE_KEY, false);
    }
    setTitleError(null);
    try {
      await api(`/api/decks/${deck.id}`, json("PATCH", { title: value }));
    } catch (error) {
      report(error, "Could not save the title.");
    } finally {
      if (!timers.current.has(TITLE_KEY)) markBusy(TITLE_KEY, false);
    }
  }, [deck.id, markBusy, report]);

  const changeTitle = (value: string) => {
    setTitle(value);
    titleRef.current = value;
    markBusy(TITLE_KEY, true);
    clearTimeout(timers.current.get(TITLE_KEY));
    timers.current.set(
      TITLE_KEY,
      setTimeout(() => void saveTitle(), AUTOSAVE_DELAY_MS),
    );
  };

  // ---- Structural changes: add, upload, move, delete ----
  // Applied to the screen at once, then sent to the server one at a time. If
  // the server refuses, the list is reloaded so the screen matches the truth.

  const resync = useCallback(async () => {
    try {
      const { items } = await api<{ items: EditorItem[] }>(`/api/decks/${deck.id}/items`);
      const before = saved.current;
      saved.current = new Map(items.map((item) => [item.id, item]));
      apply((current) => {
        // Keep edits that have not reached the server yet: an entry that
        // differs from the last saved version is newer than what came back.
        const local = new Map(current.map((entry) => [entry.id, entry]));
        const merged: StripEntry[] = items.map((item) => {
          const mine = local.get(item.id);
          return mine && !mine.pending && mine !== before.get(item.id) ? mine : item;
        });
        // Files still converting keep their placeholders, roughly in place.
        current.forEach((entry, index) => {
          if (entry.conversion) merged.splice(Math.min(index, merged.length), 0, entry);
        });
        return merged;
      });
      setSelectedId((current) =>
        items.some((item) => item.id === current) ? current : (items[0]?.id ?? null),
      );
    } catch {
      setProblem("The deck is out of step with the server. Reload the page.");
    }
  }, [apply, deck.id]);

  const enqueue = useCallback(
    (task: () => Promise<void>, failure: string) => {
      markBusy("structure", true);
      const run = queue.current.then(async () => {
        try {
          await task();
        } catch (error) {
          report(error, failure);
          await resync();
        }
      });
      queue.current = run;
      void run.then(() => {
        if (queue.current === run) markBusy("structure", false);
      });
    },
    [markBusy, report, resync],
  );

  // Where a placeholder sits among the items the server already knows about.
  const serverPosition = (placeholderId: string) => {
    const index = entriesRef.current.findIndex((entry) => entry.id === placeholderId);
    return entriesRef.current.slice(0, index).filter((entry) => !entry.pending).length;
  };

  const placeholder = blankEntry;

  const settle = (placeholderId: string, item: EditorItem | null) => {
    if (item) saved.current.set(item.id, item);
    apply((current) =>
      item
        ? current.map((entry) => (entry.id === placeholderId ? item : entry))
        : current.filter((entry) => entry.id !== placeholderId),
    );
  };

  const addQuestion = (position: number, type: QuestionType) => {
    const tempId = `pending-${crypto.randomUUID()}`;
    apply((current) =>
      insertAt(current, position, placeholder(tempId, `Adding ${ITEM_TYPE_LABELS[type]}`)),
    );
    enqueue(async () => {
      try {
        const { item } = await api<{ item: EditorItem }>(
          `/api/decks/${deck.id}/items`,
          json("POST", {
            type,
            position: serverPosition(tempId),
            ...defaultQuestion(type, newOptionId),
          }),
        );
        settle(tempId, item);
        setSelectedId(item.id);
      } catch (error) {
        settle(tempId, null);
        throw error;
      }
    }, "Could not add the question.");
  };

  const uploadSlides = (position: number, files: File[]) => {
    const pending = files.map((file) => ({ file, tempId: `pending-${crypto.randomUUID()}` }));
    apply((current) =>
      insertAt(
        current,
        position,
        ...pending.map(({ file, tempId }) => placeholder(tempId, `Uploading ${file.name}`)),
      ),
    );
    for (const { file, tempId } of pending) {
      enqueue(async () => {
        try {
          const form = new FormData();
          form.set("file", file);
          form.set("position", String(serverPosition(tempId)));
          const { item } = await api<{ item: EditorItem }>(`/api/decks/${deck.id}/slides`, {
            method: "POST",
            body: form,
          });
          settle(tempId, item);
          setSelectedId((current) => current ?? item.id);
        } catch (error) {
          settle(tempId, null);
          if (error instanceof ApiError) {
            throw new ApiError(`${file.name}: ${error.message}`, error.code, error.status);
          }
          throw error;
        }
      }, `Could not upload ${file.name}.`);
    }
  };

  // ---- Slide files (PDF, PowerPoint, OpenDocument) converted by the worker ----
  // The file goes straight to storage, the server queues a job, and a
  // placeholder sits in the strip until the job is done (section 12.4).

  const polls = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const relabel = useCallback(
    (entryId: string, pending: string) =>
      apply((current) =>
        current.map((entry) =>
          entry.id === entryId && entry.pending !== pending ? { ...entry, pending } : entry,
        ),
      ),
    [apply],
  );

  const dropEntry = useCallback(
    (entryId: string) => apply((current) => current.filter((entry) => entry.id !== entryId)),
    [apply],
  );

  const watchJob = useCallback(
    (entryId: string, jobId: string, name: string) => {
      const check = async () => {
        polls.current.delete(entryId);
        try {
          const { job } = await api<{ job: ConversionJob }>(`/api/conversions/${jobId}`);
          if (job.status === "done") {
            dropEntry(entryId);
            // Through the queue, so it lands after any change still in flight.
            enqueue(resync, "Could not load the new slides.");
            return;
          }
          if (job.status === "failed") {
            dropEntry(entryId);
            setProblem(`${name}: ${job.error ?? "This file could not be converted."}`);
            return;
          }
          relabel(entryId, conversionLabel(job));
        } catch (error) {
          if (error instanceof ApiError && (error.status === 404 || error.status === 401)) {
            dropEntry(entryId);
            report(error, "Could not check the conversion.");
            return;
          }
          // A dropped connection: keep asking.
        }
        polls.current.set(
          entryId,
          setTimeout(() => void check(), POLL_CONVERSION_MS),
        );
      };
      polls.current.set(
        entryId,
        setTimeout(() => void check(), POLL_CONVERSION_MS),
      );
    },
    [dropEntry, enqueue, relabel, report, resync],
  );

  // Pick up the files that were already converting when the page loaded.
  useEffect(() => {
    const timersNow = polls.current;
    for (const job of initialJobs) {
      watchJob(jobEntryId(job.id), job.id, job.original_name ?? "slides");
    }
    return () => {
      for (const timer of timersNow.values()) clearTimeout(timer);
      timersNow.clear();
    };
    // Once, for the jobs the server sent with the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const convertFile = (position: number, file: File) => {
    const refused = slideFileProblem(file.name, file.size);
    if (refused) {
      setProblem(`${file.name}: ${refused.message}`);
      return;
    }
    const active = entriesRef.current.filter((entry) => entry.conversion).length;
    if (active >= MAX_ACTIVE_CONVERSIONS_PER_DECK) {
      setProblem(
        `${file.name}: wait for the files that are converting to finish, then upload the next one.`,
      );
      return;
    }

    // Said once, at upload time (build plan section 12.5).
    if (slideFileKind(file.name) !== "pdf") {
      try {
        if (!window.localStorage.getItem(FLATTENED_SEEN_KEY)) {
          setNotice(FLATTENED_NOTICE);
          window.localStorage.setItem(FLATTENED_SEEN_KEY, "1");
        }
      } catch {
        // Storage is blocked: say it anyway.
        setNotice(FLATTENED_NOTICE);
      }
    }

    const entryId = `pending-${crypto.randomUUID()}`;
    const busyKey = `upload-${entryId}`;
    apply((current) =>
      insertAt(current, position, blankEntry(entryId, `Uploading ${file.name}`, true)),
    );
    // Leaving the page now would lose the upload.
    markBusy(busyKey, true);

    void (async () => {
      try {
        const upload = await api<{ path: string; signed_url: string }>(
          `/api/decks/${deck.id}/uploads`,
          json("POST", { filename: file.name, size_bytes: file.size }),
        );
        await uploadOriginal(upload.signed_url, file, (fraction) =>
          relabel(entryId, `Uploading ${file.name} ${Math.round(fraction * 100)}%`),
        );
        // Let adds and moves in flight settle, so the position is the real one.
        await queue.current;
        const { job } = await api<{ job: ConversionJob }>(
          `/api/decks/${deck.id}/conversions`,
          json("POST", {
            path: upload.path,
            original_name: file.name,
            insert_at_position: serverPosition(entryId),
          }),
        );
        relabel(entryId, conversionLabel({ ...job, original_name: file.name }));
        watchJob(entryId, job.id, file.name);
      } catch (error) {
        dropEntry(entryId);
        setProblem(
          `${file.name}: ${error instanceof ApiError ? error.message : "Could not upload this file."}`,
        );
      } finally {
        markBusy(busyKey, false);
      }
    })();
  };

  const upload = (position: number, files: File[]) => {
    const images = files.filter(isImage);
    if (images.length > 0) uploadSlides(position, images);
    // Each file after the first goes below the one before it.
    files
      .filter((file) => !isImage(file))
      .forEach((file, index) => convertFile(position + images.length + index, file));
  };

  const move = (from: number, to: number) => {
    if (from === to) return;
    apply((current) => moveItem(current, from, to));
    enqueue(async () => {
      const item_ids = entriesRef.current
        .filter((entry) => !entry.pending)
        .map((entry) => entry.id);
      await api(`/api/decks/${deck.id}/reorder`, json("POST", { item_ids }));
    }, "Could not save the new order.");
  };

  const remove = (id: string) => {
    const index = entriesRef.current.findIndex((entry) => entry.id === id);
    const item = entriesRef.current[index];
    if (!item) return;
    const name = item.type === "slide" ? "slide" : "question";
    if (!window.confirm(`Delete this ${name}? This cannot be undone.`)) return;

    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    markBusy(id, false);
    setIssues((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    apply((current) => current.filter((entry) => entry.id !== id));
    const neighbour = entriesRef.current[Math.min(index, entriesRef.current.length - 1)];
    setSelectedId(neighbour && !neighbour.pending ? neighbour.id : null);
    enqueue(async () => {
      await api(`/api/items/${id}`, { method: "DELETE" });
      saved.current.delete(id);
    }, `Could not delete the ${name}.`);
  };

  // Warn before leaving with changes that have not reached the server.
  const invalidIds = new Set(Object.keys(issues));
  const unsaved = busy.size > 0 || invalidIds.size > 0 || titleError !== null;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
    };
  }, []);

  const selected = entries.find((entry) => entry.id === selectedId && !entry.pending) ?? null;
  const selectedIndex = selected ? entries.indexOf(selected) : -1;
  const status =
    invalidIds.size > 0 || titleError
      ? { text: "Not saved. Fix the problems shown.", tone: "text-destructive" }
      : busy.size > 0
        ? { text: "Saving", tone: "text-muted-foreground" }
        : { text: "Saved", tone: "text-success" };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link
            href="/app"
            className="text-sm font-medium text-primary underline underline-offset-4"
          >
            All decks
          </Link>
          <div className="min-w-48 flex-1">
            <label htmlFor="deck-title" className="sr-only">
              Deck title
            </label>
            <Input
              id="deck-title"
              value={title}
              maxLength={200}
              aria-invalid={titleError !== null}
              aria-describedby={titleError ? "deck-title-error" : undefined}
              onChange={(event) => changeTitle(event.target.value)}
              className="max-w-xl text-lg font-semibold"
            />
          </div>
          <p
            role="status"
            aria-live="polite"
            data-save-status=""
            className={`text-sm font-medium ${status.tone}`}
          >
            {status.text}
          </p>
          {/* Always in place, so the header does not shift as changes save. */}
          {entries.length === 0 ? null : (
            <>
              <PresentOptionsButton deckId={deck.id} disabled={unsaved} />
              <PresentButton deckId={deck.id} disabled={unsaved} />
            </>
          )}
        </div>
        {titleError ? (
          <p
            id="deck-title-error"
            role="alert"
            className="mt-1 text-sm font-medium text-destructive"
          >
            {titleError}
          </p>
        ) : null}
        <p className="mt-2 text-sm text-muted-foreground">
          Changes are saved as you type and apply to future sessions only. Sessions you have already
          started keep the deck as it was.
        </p>
        {notice ? (
          <div
            data-testid="upload-notice"
            className="mt-2 flex items-start justify-between gap-4 rounded-md border border-border bg-muted p-3 text-sm"
          >
            <span>{notice}</span>
            <button
              type="button"
              className="shrink-0 font-medium underline underline-offset-4"
              onClick={() => setNotice(null)}
            >
              Got it
            </button>
          </div>
        ) : null}
        {problem ? (
          <div
            role="alert"
            className="mt-2 flex items-start justify-between gap-4 rounded-md border border-destructive p-3 text-sm text-destructive"
          >
            <span>{problem}</span>
            <button
              type="button"
              className="shrink-0 font-medium underline underline-offset-4"
              onClick={() => setProblem(null)}
            >
              Dismiss
            </button>
          </div>
        ) : null}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[18rem_minmax(0,1fr)_24rem]">
        <aside className="min-h-0 border-b border-border p-3 lg:overflow-y-auto lg:border-r lg:border-b-0">
          <ItemStrip
            entries={entries}
            selectedId={selectedId}
            invalidIds={invalidIds}
            onSelect={setSelectedId}
            onMove={move}
            onAddQuestion={addQuestion}
            onUpload={upload}
          />
        </aside>

        <section
          aria-label="Preview"
          className="flex min-h-64 items-center justify-center bg-muted p-6 lg:overflow-y-auto"
        >
          {selected ? (
            <div className="w-full">
              <p className="mb-3 text-center text-sm text-muted-foreground">
                What participants will see
              </p>
              <ItemPreview item={selected} position={selectedIndex} />
            </div>
          ) : (
            <p className="text-muted-foreground">Select an item to preview it.</p>
          )}
        </section>

        <aside
          aria-label="Properties"
          className="min-h-0 border-t border-border p-4 lg:overflow-y-auto lg:border-t-0 lg:border-l"
        >
          {selected ? (
            <PropertiesPanel
              key={selected.id}
              item={selected}
              issues={issues[selected.id] ?? []}
              onChange={(patch) => changeItem(selected.id, patch)}
              onDelete={() => remove(selected.id)}
            />
          ) : (
            <p className="text-muted-foreground">Nothing is selected.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
