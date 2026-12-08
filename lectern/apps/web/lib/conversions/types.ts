import type { ConversionStatus } from "@lectern/shared";

// A conversion job as the editor sees it. `error` is written by the worker
// for the presenter and is safe to show.
export type ConversionJob = {
  id: string;
  status: ConversionStatus;
  original_name: string | null;
  insert_at_position: number | null;
  page_count: number | null;
  error: string | null;
};

export const CONVERSION_COLUMNS =
  "id, status, original_name, insert_at_position, page_count, error" as const;

// How many files one deck may have waiting or converting at a time.
export const MAX_ACTIVE_CONVERSIONS_PER_DECK = 3;
