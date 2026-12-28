import { strict as assert } from "node:assert";
import { test } from "node:test";
import { pageStoryFeed } from "../src/stories/feed-page";
import type { StoryFeedGroup } from "../src/stories/feed-presentation";

const groups: StoryFeedGroup[] = ["a", "b", "c"].map(ownerId => ({
  ownerId, ownerDisplayName: ownerId,
  stories: [{ id: ownerId, publishedAtMs: 1, expiresAtMs: 86400001, mediaType: "image/png", viewedByMe: false }],
}));

test("pages whole groups with a terminal offset", () => {
  const first = pageStoryFeed(groups, 0, 2);
  assert.deepEqual(first.items.map(g => g.ownerId), ["a", "b"]);
  assert.equal(first.nextOffset, 2);
  const last = pageStoryFeed(groups, 2, 2);
  assert.deepEqual(last.items.map(g => g.ownerId), ["c"]);
  assert.equal(last.nextOffset, null);
  assert.deepEqual(pageStoryFeed(groups, 9, 2), { items: [], nextOffset: null });
});

test("rejects invalid bounds", () => {
  for (const [offset, limit] of [[-1, 1], [0, 0], [0, 101], [0.5, 1], [0, NaN]]) {
    assert.throws(() => pageStoryFeed(groups, offset, limit), RangeError);
  }
});
