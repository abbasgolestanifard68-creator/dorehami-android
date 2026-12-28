import { strict as assert } from "node:assert";
import { test } from "node:test";
import { moveStoryPlayback } from "../src/stories/playback";
import type { StoryFeedGroup } from "../src/stories/feed-presentation";

const group: StoryFeedGroup = {
  ownerId: "a", ownerDisplayName: "A",
  stories: ["1", "2", "3"].map(id => ({
    id, publishedAtMs: 1, expiresAtMs: 86400001, mediaType: "image/png", viewedByMe: false,
  })),
};

test("moves within a story group without wrapping", () => {
  assert.equal(moveStoryPlayback(group, "1", "next"), "2");
  assert.equal(moveStoryPlayback(group, "2", "previous"), "1");
  assert.equal(moveStoryPlayback(group, "1", "previous"), null);
  assert.equal(moveStoryPlayback(group, "3", "next"), null);
  assert.equal(moveStoryPlayback(group, "missing", "next"), null);
  assert.equal(moveStoryPlayback({ ...group, stories: [] }, "1", "next"), null);
});
