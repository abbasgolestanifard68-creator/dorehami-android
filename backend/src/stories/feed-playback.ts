import type { StoryFeedGroup } from "./feed-presentation";

export interface StoryPlaybackPosition {
  ownerId: string;
  storyId: string;
}

/** Move through the already ordered, authorized feed without wrapping at either end.
 * The caller must rebuild the feed to enforce current expiry and authorization.
 */
export function moveStoryFeedPlayback(
  groups: readonly StoryFeedGroup[],
  ownerId: string,
  storyId: string,
  direction: "next" | "previous",
): StoryPlaybackPosition | null {
  const groupIndex = groups.findIndex(group => group.ownerId === ownerId);
  if (groupIndex < 0) return null;
  const group = groups[groupIndex];
  const storyIndex = group.stories.findIndex(story => story.id === storyId);
  if (storyIndex < 0) return null;

  const step = direction === "next" ? 1 : -1;
  const withinGroup = group.stories[storyIndex + step];
  if (withinGroup) return { ownerId: group.ownerId, storyId: withinGroup.id };

  for (let i = groupIndex + step; i >= 0 && i < groups.length; i += step) {
    const candidate = groups[i];
    if (candidate.stories.length === 0) continue;
    const target = direction === "next"
      ? candidate.stories[0]
      : candidate.stories[candidate.stories.length - 1];
    return { ownerId: candidate.ownerId, storyId: target.id };
  }
  return null;
}
