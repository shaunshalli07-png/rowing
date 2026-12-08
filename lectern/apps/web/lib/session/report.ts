import type { ItemType } from "@lectern/shared";
import type { IdentityMode, ItemResults, SessionMode, SessionStatus } from "./types";

// What session_report returns. For presenters only: it holds answer keys.
export type SessionReport = {
  session: {
    id: string;
    title: string | null;
    status: SessionStatus;
    mode: SessionMode;
    identity_mode: IdentityMode;
    created_at: string;
    started_at: string | null;
    ended_at: string | null;
  };
  participant_count: number;
  // People who answered at least one question.
  active_count: number;
  items: {
    id: string;
    position: number;
    type: ItemType;
    content: unknown;
    answer_key: unknown;
    // The slide's text, used to tell slides apart.
    label: string | null;
    response_count: number;
    correct_count: number;
    lost_count: number;
    results: ItemResults | null;
  }[];
  // Null unless the session is named.
  participants:
    { id: string; name: string | null; answered: number; marked: number; correct: number }[] | null;
};

// A share as a whole percentage, or null when there is nothing to divide by.
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}
