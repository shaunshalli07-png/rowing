import { SLIDE_FILE_KINDS, type SlideFileKind } from "@lectern/shared";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

// Where an original lands in the private `originals` bucket. The name is
// ours, not the presenter's: nothing they type becomes part of a path.
export function originalPath(
  workspaceId: string,
  deckId: string,
  uploadId: string,
  kind: SlideFileKind,
): string {
  return `${workspaceId}/${deckId}/uploads/${uploadId}.${kind}`;
}

// The kind of an upload path, but only when it is exactly a path that
// `originalPath` would have made for this workspace and deck.
export function kindOfOriginalPath(
  path: string,
  workspaceId: string,
  deckId: string,
): SlideFileKind | null {
  const match = new RegExp(`^(${UUID})/(${UUID})/uploads/${UUID}\\.([a-z]+)$`).exec(path);
  if (!match || match[1] !== workspaceId || match[2] !== deckId) return null;
  return SLIDE_FILE_KINDS.find((kind) => kind === match[3]) ?? null;
}
