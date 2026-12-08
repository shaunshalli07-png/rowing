import type { ItemType } from "@lectern/shared";

// An item as the editor holds it. Image URLs are short lived signed URLs,
// made on the server and never stored in the deck tables.
export type EditorItem = {
  id: string;
  position: number;
  type: ItemType;
  content: unknown;
  answer_key: unknown;
  settings: unknown;
  extracted_text: string | null;
  speaker_notes: string | null;
  width: number | null;
  height: number | null;
  image_url: string | null;
  thumb_url: string | null;
};

export type EditorDeck = { id: string; title: string };

export type DeckSummary = {
  id: string;
  title: string;
  updated_at: string;
  slide_count: number;
  question_count: number;
};
