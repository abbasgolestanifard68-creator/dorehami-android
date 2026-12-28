import { strict as assert } from "node:assert";
import { test } from "node:test";
import { moveStoryFeedPlayback } from "../src/stories/feed-playback";
import type { StoryFeedGroup } from "../src/stories/feed-presentation";

const group = (ownerId: string, ids: string[]): StoryFeedGroup => ({
  ownerId, ownerDisplayName: ownerId,
  stories: ids.map(id => ({
    id, publishedAtMs: 1, expiresAtMs: 86400001, mediaType: "image/png", viewedByMe: false,
  })),
});
const feed = [group("a", ["a1", "a2"]), group("empty", []), group("b", ["b1"]), group("c", ["c1", "c2"])];

test("traverses stories and groups in feed order", () => {
  assert.deepEqual(moveStoryFeedPlayback(feed, "a", "a1", "next"), { ownerId: "a", storyId: "a2" });
  assert.deepEqual(moveStoryFeedPlayback(feed, "a", "a2", "next"), { ownerId: "b", storyId: "b1" });
  assert.deepEqual(moveStoryFeedPlayback(feed, "c", "c1", "previous"), { ownerId: "b", storyId: "b1" });
  assert.deepEqual(moveStoryFeedPlayback(feed, "b", "b1", "previous"), { ownerId: "a", storyId: "a2" });
  assert.deepEqual(moveStoryFeedPlayback(feed, "b", "b1", "next"), { ownerId: "c", storyId: "c1" });
});

test("does not wrap and rejects unknown positions", () => {
  assert.equal(moveStoryFeedPlayback(feed, "a", "a1", "previous"), null);
  assert.equal(moveStoryFeedPlayback(feed, "c", "c2", "next"), null);
  assert.equal(moveStoryFeedPlayback(feed, "missing", "a1", "next"), null);
  assert.equal(moveStoryFeedPlayback(feed, "a", "missing", "next"), null);
  assert.equal(moveStoryFeedPlayback([], "a", "a1", "next"), null);
});
