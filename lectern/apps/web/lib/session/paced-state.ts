import type { ItemType } from "@lectern/shared";
import { maxEntries } from "./participant-state";
import type { ItemStatus, PacedState, SessionMode, SessionStatus } from "./types";

// What paced_state_raw returns. It includes every answer key, so it must
// never be sent to a browser as it is.
export type RawPacedState = {
  session: {
    id: string;
    title: string | null;
    status: SessionStatus;
    mode: SessionMode;
    settings: Record<string, unknown> | null;
    state_version: number;
  };
  participant: { finished_at: string | null; paced_position: number } | null;
  items: {
    id: string;
    position: number;
    type: ItemType;
    status: ItemStatus;
    content: unknown;
    answer_key: unknown;
    settings: Record<string, unknown> | null;
    image_url: string | null;
    image_url_expires_at: string | null;
    extracted_text: string | null;
    my_response: unknown;
    is_correct: boolean | null;
  }[];
};

export const instantFeedback = (settings: Record<string, unknown> | null | undefined): boolean =>
  settings?.instant_feedback === true;

// Builds what a participant in a student-paced session may see. This is the
// one place that decides when an answer key leaves the server in this mode
// (security rule 7.4): after the session has ended, or, with instant
// feedback on, for a question this participant has already answered. Whether
// an answer was right is answer key data too, and follows the same rule.
export function assemblePacedState(raw: RawPacedState): PacedState {
  const { session } = raw;
  const ended = session.status === "ended";
  const feedback = instantFeedback(session.settings);
  // Nothing about the deck is sent before the presenter starts.
  const items = session.status === "lobby" ? [] : raw.items;

  return {
    v: session.state_version,
    session: {
      id: session.id,
      title: session.title,
      status: session.status,
      instant_feedback: feedback,
    },
    finished: raw.participant?.finished_at != null,
    position: raw.participant?.paced_position ?? 0,
    items: items.map((item) => {
      const answered = item.my_response != null;
      const showKey = item.type !== "slide" && (ended || (feedback && answered));
      return {
        id: item.id,
        position: item.position,
        type: item.type,
        status: item.status,
        content: item.content,
        image_url: item.type === "slide" ? item.image_url : null,
        alt_text: item.type === "slide" ? item.extracted_text?.trim() || null : null,
        my_response: item.my_response ?? null,
        answer_key: showKey ? (item.answer_key ?? null) : null,
        is_correct: showKey ? (item.is_correct ?? null) : null,
        // With instant feedback an answer is final once sent.
        allow_change: item.settings?.allow_change !== false && !feedback,
        max_entries: item.type === "word_cloud" ? maxEntries(item.settings) : null,
      };
    }),
  };
}
