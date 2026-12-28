import { strict as assert } from "node:assert";
import { test } from "node:test";
import { orderStoryFeed } from "../src/stories/feed-order";
import type { StoryFeedGroup } from "../src/stories/feed-presentation";

const group = (ownerId: string, publishedAtMs: number, viewedByMe: boolean): StoryFeedGroup => ({
  ownerId, ownerDisplayName: ownerId,
  stories: [{ id: ownerId, publishedAtMs, expiresAtMs: publishedAtMs + 86400000, viewedByMe, mediaType: "image/png" }],
});

test("unread groups precede read groups, then newest first", () => {
  const input = [group("read", 50, true), group("old", 10, false), group("new", 30, false)];
  assert.deepEqual(orderStoryFeed(input).map(g => g.ownerId), ["new", "old", "read"]);
  assert.deepEqual(input.map(g => g.ownerId), ["read", "old", "new"]);
});

test("ties use owner ID and empty groups are omitted", () => {
  const empty = { ...group("empty", 1, false), stories: [] };
  assert.deepEqual(orderStoryFeed([group("b", 10, true), empty, group("a", 10, true)]).map(g => g.ownerId), ["a", "b"]);
});
