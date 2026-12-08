import "server-only";
import type { ItemType, Tables } from "@lectern/shared";
import type { PresenterContext } from "@/lib/api/presenter";
import { CONVERSION_COLUMNS, type ConversionJob } from "@/lib/conversions/types";
import type { DeckSummary, EditorDeck, EditorItem } from "./types";

type Supabase = PresenterContext["supabase"];
type ItemRow = Tables<"items">;

const EDITOR_URL_TTL_SECONDS = 24 * 60 * 60;

// Signs slide image URLs in one batch, as the signed in presenter. Storage
// row level security only signs objects in the presenter's own workspaces.
async function signPaths(supabase: Supabase, paths: string[]): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  if (paths.length === 0) return signed;
  const { data, error } = await supabase.storage
    .from("slides")
    .createSignedUrls(paths, EDITOR_URL_TTL_SECONDS);
  if (error) {
    console.error("Signing slide URLs failed:", error.message);
    return signed;
  }
  for (const entry of data) {
    if (entry.path && entry.signedUrl) signed.set(entry.path, entry.signedUrl);
  }
  return signed;
}

export async function toEditorItems(supabase: Supabase, rows: ItemRow[]): Promise<EditorItem[]> {
  const paths = rows.flatMap((row) => [row.image_path, row.thumb_path]).filter((p) => p !== null);
  const urls = await signPaths(supabase, paths);
  return rows.map((row) => ({
    id: row.id,
    position: row.position,
    type: row.type as ItemType,
    content: row.content,
    answer_key: row.answer_key,
    settings: row.settings,
    extracted_text: row.extracted_text,
    speaker_notes: row.speaker_notes,
    width: row.width,
    height: row.height,
    image_url: row.image_path ? (urls.get(row.image_path) ?? null) : null,
    thumb_url: row.thumb_path ? (urls.get(row.thumb_path) ?? null) : null,
  }));
}

export async function loadDeckForEditor(
  supabase: Supabase,
  deckId: string,
): Promise<{ deck: EditorDeck; items: EditorItem[]; jobs: ConversionJob[] } | null> {
  const { data: deck } = await supabase
    .from("decks")
    .select("id, title")
    .eq("id", deckId)
    .is("archived_at", null)
    .maybeSingle();
  if (!deck) return null;

  const { data: rows, error } = await supabase
    .from("items")
    .select("*")
    .eq("deck_id", deckId)
    .order("position");
  if (error) throw new Error(`Loading items failed: ${error.message}`);

  // Files still waiting or converting, so their placeholders survive a reload.
  const { data: jobs } = await supabase
    .from("conversion_jobs")
    .select(CONVERSION_COLUMNS)
    .eq("deck_id", deckId)
    .in("status", ["queued", "processing"])
    .order("created_at");

  return {
    deck,
    items: await toEditorItems(supabase, rows),
    jobs: (jobs ?? []) as ConversionJob[],
  };
}

export async function listDecks(supabase: Supabase): Promise<DeckSummary[]> {
  const { data, error } = await supabase
    .from("decks")
    .select("id, title, updated_at, items(type)")
    .is("archived_at", null)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(`Loading decks failed: ${error.message}`);

  return data.map((deck) => {
    const slides = deck.items.filter((item) => item.type === "slide").length;
    return {
      id: deck.id,
      title: deck.title,
      updated_at: deck.updated_at,
      slide_count: slides,
      question_count: deck.items.length - slides,
    };
  });
}
