import type { ItemType } from "@lectern/shared";
import type {
  IdentityMode,
  ItemResults,
  ItemStatus,
  ParticipantState,
  SessionMode,
  SessionStatus,
} from "./types";

// What participant_state_raw returns. It includes the answer key, so it must
// never be sent to a browser as it is.
export type RawParticipantState = {
  participant_exists: boolean;
  session: {
    id: string;
    title: string | null;
    status: SessionStatus;
    mode: SessionMode;
    identity_mode: IdentityMode;
    settings: Record<string, unknown> | null;
    current_position: number;
    state_version: number;
  };
  total: number;
  item: {
    id: string;
    type: ItemType;
    status: ItemStatus;
    content: unknown;
    answer_key: unknown;
    settings: Record<string, unknown> | null;
    image_url: string | null;
    image_url_expires_at: string | null;
    extracted_text: string | null;
    my_response: unknown;
    flagged_lost: boolean;
    results: ItemResults | null;
  } | null;
  next: { type: ItemType; image_url: string | null } | null;
};

// Builds the participant state (build plan section 8.3) from the raw rows.
// This is the one place that decides what a participant may see:
// the answer key and the results leave the server only for a revealed item.
export function assembleParticipantState(raw: RawParticipantState): ParticipantState {
  const { session } = raw;
  // In a student-paced session there is no shared current item: the paced
  // endpoint serves the items, under its own rules.
  const live = session.status === "live" && session.mode === "presenter_paced";
  const item = live ? raw.item : null;
  const revealed = item?.status === "revealed";

  return {
    v: session.state_version,
    session: {
      id: session.id,
      title: session.title,
      status: session.status,
      mode: session.mode,
      identity_mode: session.identity_mode,
      allow_scroll_back: session.settings?.allow_scroll_back !== false,
    },
    position: session.current_position,
    total: raw.total,
    item: item
      ? {
          id: item.id,
          type: item.type,
          status: item.status,
          content: item.content,
          image_url: item.type === "slide" ? item.image_url : null,
          alt_text: item.type === "slide" ? item.extracted_text?.trim() || null : null,
          my_response: item.my_response ?? null,
          answer_key: revealed ? (item.answer_key ?? null) : null,
          results: revealed ? (item.results ?? null) : null,
          flagged_lost: item.flagged_lost,
          allow_change: item.settings?.allow_change !== false,
          max_entries: item.type === "word_cloud" ? maxEntries(item.settings) : null,
        }
      : null,
    preload: live && raw.next?.type === "slide" && raw.next.image_url ? [raw.next.image_url] : [],
  };
}

export function maxEntries(settings: Record<string, unknown> | null | undefined): number {
  const value = Number(settings?.max_entries);
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : 3;
}
