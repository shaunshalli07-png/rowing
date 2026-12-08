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

// One item of a student-paced session, as its participant sees it.
export type PacedItem = {
  id: string;
  position: number;
  type: ItemType;
  status: ItemStatus;
  content: unknown;
  image_url: string | null;
  alt_text: string | null;
  my_response: unknown;
  // Both null until the session has ended, or, with instant feedback on,
  // until this participant has answered the question (security rule 7.4).
  answer_key: unknown;
  is_correct: boolean | null;
  allow_change: boolean;
  max_entries: number | null;
};

export type PacedState = {
  v: number;
  session: {
    id: string;
    title: string | null;
    status: SessionStatus;
    instant_feedback: boolean;
  };
  // True once the participant has said they are done. Answers are then locked.
  finished: boolean;
  // Where the participant last answered, so a reload carries on from there.
  position: number;
  items: PacedItem[];
};

// One earlier slide, for scroll back.
export type HistorySlide = { position: number; image_url: string | null; alt_text: string | null };

// Sent with the reply to an answer, only when instant feedback is on.
export type AnswerFeedback = { is_correct: boolean | null; answer_key: unknown };

export type ProgressCell = "answered" | "correct" | "incorrect";
export type ProgressGrid = {
  status: SessionStatus;
  questions: {
    id: string;
    position: number;
    type: ItemType;
    prompt: string | null;
    marked: boolean;
  }[];
  participants: {
    id: string;
    number: number;
    // Null in anonymous sessions, which store no names.
    name: string | null;
    finished: boolean;
    cells: Record<string, ProgressCell>;
  }[];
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
  // How many people have flagged the item as "I'm lost".
  lost_count: number;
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
