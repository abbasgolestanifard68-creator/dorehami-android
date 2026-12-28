import { isStoryWithinLifetime, storyExpiresAt } from "./lifetime";

/** Internal input: caller must already have authorized each story for this viewer.
 * Never pass raw database rows to the client; this projection omits storage data.
 */
export interface AuthorizedStory {
  id: string;
  ownerId: string;
  ownerDisplayName: string;
  publishedAtMs: number;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  viewedByMe: boolean;
}

export interface StoryFeedItem {
  id: string;
  publishedAtMs: number;
  expiresAtMs: number;
  mediaType: AuthorizedStory["mediaType"];
  viewedByMe: boolean;
}

export interface StoryFeedGroup {
  ownerId: string;
  ownerDisplayName: string;
  stories: StoryFeedItem[];
}

/** Presentation only: relationship authorization must happen before this function. */
export function groupAuthorizedStories(rows: readonly AuthorizedStory[], nowMs: number): StoryFeedGroup[] {
  const groups = new Map<string, StoryFeedGroup>();
  for (const row of rows) {
    if (!isStoryWithinLifetime(row.publishedAtMs, nowMs)) continue;
    let group = groups.get(row.ownerId);
    if (!group) {
      group = { ownerId: row.ownerId, ownerDisplayName: row.ownerDisplayName, stories: [] };
      groups.set(row.ownerId, group);
    }
    group.stories.push({
      id: row.id, publishedAtMs: row.publishedAtMs,
      expiresAtMs: storyExpiresAt(row.publishedAtMs),
      mediaType: row.mediaType, viewedByMe: row.viewedByMe,
    });
  }
  for (const group of groups.values()) {
    group.stories.sort((a, b) => a.publishedAtMs - b.publishedAtMs || a.id.localeCompare(b.id));
  }
  return [...groups.values()];
}
