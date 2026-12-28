import type { StoryFeedGroup } from "./feed-presentation";

/** Navigate a single already-authorized, unexpired story group.
 * Rebuild the group at playback time before calling; this is presentation only.
 */
export function moveStoryPlayback(group: StoryFeedGroup, currentId: string, direction: "next" | "previous"): string | null {
  const index = group.stories.findIndex(story => story.id === currentId);
  if (index < 0) return null;
  const target = index + (direction === "next" ? 1 : -1);
  return group.stories[target]?.id ?? null;
}
