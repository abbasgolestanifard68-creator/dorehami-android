import type { StoryFeedGroup } from "./feed-presentation";

/** Presentation ordering only. Input must already be authorized and unexpired. */
export function orderStoryFeed(groups: readonly StoryFeedGroup[]): StoryFeedGroup[] {
  const hasUnread = (g: StoryFeedGroup) => g.stories.some(s => !s.viewedByMe);
  const latest = (g: StoryFeedGroup) => g.stories.reduce((max, s) => Math.max(max, s.publishedAtMs), -Infinity);
  return groups.filter(g => g.stories.length > 0).slice().sort((a, b) =>
    Number(hasUnread(b)) - Number(hasUnread(a)) ||
    latest(b) - latest(a) ||
    (a.ownerId < b.ownerId ? -1 : a.ownerId > b.ownerId ? 1 : 0)
  );
}
