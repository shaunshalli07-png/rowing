"use client";

import { useRef, useState } from "react";
import {
  IMAGE_UPLOAD_MIME_TYPES,
  ITEM_TYPE_LABELS,
  MAX_IMAGE_UPLOAD_MB,
  MAX_SLIDE_FILE_MB,
  QUESTION_TYPES,
  type QuestionType,
} from "@lectern/shared";
import type { EditorItem } from "@/lib/decks/types";
import { readPrompt } from "@/lib/editor/drafts";
import { cn } from "@/lib/utils";

// An entry in the strip: a saved item, or a placeholder for one that is still
// being created or uploaded. A `conversion` placeholder stands for a whole
// file the worker is turning into slides.
export type StripEntry = EditorItem & { pending?: string; conversion?: boolean };

// Images are processed at once. The other kinds go to the conversion worker.
// Keynote is listed only so that choosing one gets a helpful message.
const UPLOAD_ACCEPT = [...IMAGE_UPLOAD_MIME_TYPES, ".pdf", ".pptx", ".ppt", ".odp", ".key"].join(
  ",",
);

type Props = {
  entries: StripEntry[];
  selectedId: string | null;
  invalidIds: Set<string>;
  onSelect: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onAddQuestion: (position: number, type: QuestionType) => void;
  onUpload: (position: number, files: File[]) => void;
};

const smallButton =
  "inline-flex size-8 items-center justify-center rounded-md text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-30";

export function ItemStrip(props: Props) {
  const { entries, selectedId, invalidIds, onSelect, onMove } = props;
  const [openAt, setOpenAt] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const dragFrom = useRef<number | null>(null);

  const addSlot = (position: number, prominent = false) => (
    <AddSlot
      position={position}
      prominent={prominent}
      open={openAt === position}
      onToggle={() => setOpenAt(openAt === position ? null : position)}
      onAddQuestion={(type) => {
        setOpenAt(null);
        props.onAddQuestion(position, type);
      }}
      onUpload={(files) => {
        setOpenAt(null);
        props.onUpload(position, files);
      }}
    />
  );

  return (
    <nav aria-label="Deck items" className="space-y-1">
      {entries.length === 0 ? (
        <p className="pb-2 text-sm text-muted-foreground">
          This deck is empty. Add a question or upload your slides to start.
        </p>
      ) : null}
      <ol className="space-y-1">
        {entries.map((entry, index) => (
          <li key={entry.id}>
            {addSlot(index)}
            <div
              draggable={!entry.pending}
              onDragStart={(event) => {
                dragFrom.current = index;
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", entry.id);
              }}
              onDragOver={(event) => {
                if (dragFrom.current === null) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (dropAt !== index) setDropAt(index);
              }}
              onDragLeave={() => setDropAt((current) => (current === index ? null : current))}
              onDrop={(event) => {
                event.preventDefault();
                const from = dragFrom.current;
                dragFrom.current = null;
                setDropAt(null);
                if (from !== null && from !== index) onMove(from, index);
              }}
              onDragEnd={() => {
                dragFrom.current = null;
                setDropAt(null);
              }}
              data-item-id={entry.id}
              data-pending={entry.pending ? "" : undefined}
              className={cn(
                "flex items-stretch gap-1 rounded-md border p-1",
                entry.id === selectedId ? "border-primary bg-muted" : "border-border",
                dropAt === index && "outline-2 outline-primary",
                entry.pending && "opacity-60",
              )}
            >
              <button
                type="button"
                disabled={Boolean(entry.pending)}
                aria-current={entry.id === selectedId ? "true" : undefined}
                onClick={() => onSelect(entry.id)}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-sm p-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="w-6 shrink-0 text-center text-sm text-muted-foreground tabular-nums">
                  {index + 1}
                </span>
                <Thumb entry={entry} />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-muted-foreground">
                    {entry.pending ?? ITEM_TYPE_LABELS[entry.type]}
                  </span>
                  <span className="block truncate text-sm">
                    {entry.pending
                      ? ""
                      : entry.type === "slide"
                        ? // The slide's own text is easier to find in a long deck.
                          entry.extracted_text?.trim() || `Slide ${index + 1}`
                        : readPrompt(entry.content) || "No question text"}
                  </span>
                  {invalidIds.has(entry.id) ? (
                    <span className="block text-xs font-medium text-destructive">Not saved</span>
                  ) : null}
                </span>
              </button>
              {entry.pending ? null : (
                <span className="flex flex-col justify-center">
                  <button
                    type="button"
                    className={smallButton}
                    aria-label={`Move item ${index + 1} up`}
                    disabled={index === 0}
                    onClick={() => onMove(index, index - 1)}
                  >
                    <span aria-hidden>↑</span>
                  </button>
                  <button
                    type="button"
                    className={smallButton}
                    aria-label={`Move item ${index + 1} down`}
                    disabled={index === entries.length - 1}
                    onClick={() => onMove(index, index + 1)}
                  >
                    <span aria-hidden>↓</span>
                  </button>
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
      {addSlot(entries.length, true)}
    </nav>
  );
}

function Thumb({ entry }: { entry: StripEntry }) {
  const frame = "h-10 w-16 shrink-0 rounded-sm border border-border bg-background";
  if (entry.type === "slide" && entry.thumb_url) {
    return (
      // Signed URL from private storage: not suitable for the image optimiser.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={entry.thumb_url} alt="" loading="lazy" className={cn(frame, "object-cover")} />
    );
  }
  return (
    <span aria-hidden className={cn(frame, "flex items-center justify-center text-sm font-medium")}>
      {entry.type === "slide" ? "" : "?"}
    </span>
  );
}

function AddSlot({
  position,
  prominent,
  open,
  onToggle,
  onAddQuestion,
  onUpload,
}: {
  position: number;
  prominent: boolean;
  open: boolean;
  onToggle: () => void;
  onAddQuestion: (type: QuestionType) => void;
  onUpload: (files: File[]) => void;
}) {
  const menuItem =
    "flex min-h-11 w-full items-center rounded-md px-3 text-left text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring";
  return (
    <div className="pb-1">
      <button
        type="button"
        aria-expanded={open}
        aria-label={prominent ? undefined : `Add an item at position ${position + 1}`}
        onClick={onToggle}
        className={cn(
          "w-full rounded-md text-sm focus-visible:outline-2 focus-visible:outline-ring",
          prominent
            ? "min-h-11 border border-dashed border-input font-medium hover:bg-muted"
            : "h-5 text-muted-foreground opacity-50 hover:bg-muted hover:opacity-100 focus-visible:opacity-100",
          open && "opacity-100",
        )}
      >
        {prominent ? "Add item" : <span aria-hidden>+</span>}
      </button>
      {open ? (
        <div className="mt-1 rounded-md border border-border bg-background p-1 shadow-sm">
          <p className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">Question</p>
          {QUESTION_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              className={menuItem}
              onClick={() => onAddQuestion(type)}
            >
              {ITEM_TYPE_LABELS[type]}
            </button>
          ))}
          <p className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">Slides</p>
          <label
            className={cn(
              menuItem,
              "cursor-pointer focus-within:outline-2 focus-within:outline-ring",
            )}
          >
            Upload slides here
            <input
              type="file"
              multiple
              accept={UPLOAD_ACCEPT}
              className="sr-only"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (files.length > 0) onUpload(files);
              }}
            />
          </label>
          <p className="px-3 pb-2 text-xs text-muted-foreground">
            PDF, PowerPoint or OpenDocument files up to {MAX_SLIDE_FILE_MB} MB, or PNG, JPEG or WebP
            images up to {MAX_IMAGE_UPLOAD_MB} MB each.
          </p>
        </div>
      ) : null}
    </div>
  );
}
