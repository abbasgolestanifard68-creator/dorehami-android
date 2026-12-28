import type { StoryFeedGroup } from "./feed-presentation";

/** Page a previously ordered, authorized snapshot by owner, never splitting a group.
 * Offset is valid only for the same snapshot; this is not a persistent API cursor.
 */
export function pageStoryFeed(groups: readonly StoryFeedGroup[], offset: number, limit: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError("Invalid story feed page bounds");
  }
  const items = groups.slice(offset, offset + limit);
  const next = offset + items.length;
  return { items, nextOffset: next < groups.length ? next : null };
}
