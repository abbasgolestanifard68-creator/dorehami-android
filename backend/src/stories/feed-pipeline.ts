import { groupAuthorizedStories, type AuthorizedStory, type StoryFeedGroup } from "./feed-presentation";
import { orderStoryFeed } from "./feed-order";

/** Caller must authorize rows for the current viewer before calling. */
export function buildStoryFeed(authorizedRows: readonly AuthorizedStory[], nowMs: number): StoryFeedGroup[] {
  return orderStoryFeed(groupAuthorizedStories(authorizedRows, nowMs));
}
