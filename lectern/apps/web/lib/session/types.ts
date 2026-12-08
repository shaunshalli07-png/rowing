import type { ItemType } from "@lectern/shared";

// Shapes sent to browsers. Safe to import from client components.

export type SessionStatus = "lobby" | "live" | "ended";
export type ItemStatus = "showing" | "pending" | "open" | "closed" | "revealed";
export type SessionMode = "presenter_paced" | "student_paced";
export type IdentityMode = "anonymous" | "named";

export type ChoiceResults = { total: number; counts: Record<string, number> };
export type RatingResults = { total: number; mean: number | null; counts: Record<string, number> };
// `hidden` is present only in what the presenter console is sent.
export type WordCloudResults = {
  total: number;
  words: { text: string; n: number; hidden?: boolean }[];
};
export type FreeTextResults = {
  total: number;
  entries: { id: string; text: string; hidden?: boolean }[];
};
export type ItemResults = { total: number } & Record<string, unknown>;

// Build plan section 8.3.
export type ParticipantItem = {
  id: string;
  type: ItemType;
  status: ItemStatus;
  content: unknown;
  image_url: string | null;
  alt_text: string | null;
  my_response: unknown;
  // Present only when status is revealed (security rule 7.4).
  answer_key: unknown;
  results: ItemResults | null;
  flagged_lost: boolean;
  allow_change: boolean;
  // Word cloud only: how many entries one participant may send.
  max_entries: number | null;
};

export type ParticipantState = {
  v: number;
  session: {
    id: string;
    title: string | null;
    status: SessionStatus;
    mode: SessionMode;
    identity_mode: IdentityMode;
    allow_scroll_back: boolean;
  };
  position: number;
  total: number;
  item: ParticipantItem | null;
  preload: string[];
};

export type PresenterItem = {
  id: string;
  position: number;
  type: ItemType;
  status: ItemStatus;
  content: unknown;
  answer_key: unknown;
  image_url: string | null;
  alt_text: string | null;
  speaker_notes: string | null;
  response_count: number;
};

export type PresenterState = {
  v: number;
  session: {
    id: string;
    title: string | null;
    status: SessionStatus;
    mode: SessionMode;
    identity_mode: IdentityMode;
    join_code: string;
    results_on_screen: boolean;
  };
  position: number;
  total: number;
  participant_count: number;
  item: PresenterItem | null;
  next: { type: ItemType; content: unknown; image_url: string | null } | null;
};

export type ResultsPayload = {
  participant_count: number;
  response_count: number;
  results: ItemResults | null;
};

export const PRESENTER_ACTIONS = [
  "start",
  "next",
  "prev",
  "goto",
  "open",
  "close",
  "reveal",
  "toggle_results_on_screen",
  "end",
] as const;
export type PresenterAction = (typeof PRESENTER_ACTIONS)[number];

export const sessionChannel = (sessionId: string) => `session-${sessionId}`;
