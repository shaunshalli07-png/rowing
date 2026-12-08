// Pure ordering helpers used by the editor for optimistic updates. The
// database functions deck_reorder_items, deck_insert_item and
// deck_delete_item apply the same rules in one transaction each.

// Moves the element at `from` so that it ends up at index `to`.
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const result = [...list];
  if (from < 0 || from >= result.length) return result;
  const target = Math.max(0, Math.min(result.length - 1, to));
  const [moved] = result.splice(from, 1);
  result.splice(target, 0, moved as T);
  return result;
}

// Inserts `items` so that the first of them lands at `position` (clamped).
export function insertAt<T>(list: readonly T[], position: number, ...items: T[]): T[] {
  const target = Math.max(0, Math.min(list.length, position));
  return [...list.slice(0, target), ...items, ...list.slice(target)];
}

export function removeAt<T>(list: readonly T[], index: number): T[] {
  if (index < 0 || index >= list.length) return [...list];
  return [...list.slice(0, index), ...list.slice(index + 1)];
}

// True when `proposed` holds exactly the ids in `current`, each once, in any order.
export function isPermutation(current: readonly string[], proposed: readonly string[]): boolean {
  if (current.length !== proposed.length) return false;
  const remaining = new Set(current);
  if (remaining.size !== current.length) return false;
  for (const id of proposed) {
    if (!remaining.delete(id)) return false;
  }
  return remaining.size === 0;
}

// Rewrites positions as a dense 0..n-1 sequence in list order.
export function withDensePositions<T extends { position: number }>(list: readonly T[]): T[] {
  return list.map((item, index) => (item.position === index ? item : { ...item, position: index }));
}
