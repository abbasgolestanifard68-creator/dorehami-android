import { strict as assert } from "node:assert";
import { test } from "node:test";
import { buildStoryFeed } from "../src/stories/feed-pipeline";
import type { AuthorizedStory } from "../src/stories/feed-presentation";
import { STORY_LIFETIME_MS } from "../src/stories/lifetime";

const row = (id: string, ownerId: string, publishedAtMs: number, viewedByMe: boolean): AuthorizedStory =>
  ({ id, ownerId, ownerDisplayName: ownerId, publishedAtMs, viewedByMe, mediaType: "image/png" });

test("feed pipeline excludes expired stories and prioritizes unread groups", () => {
  const now = STORY_LIFETIME_MS + 100;
  const rows = [row("expired", "x", 100, false), row("read", "a", 200, true),
    row("unread", "b", 150, false), row("future", "c", now + 1, false)];
  const result = buildStoryFeed(rows, now);
  assert.deepEqual(result.map(g => g.ownerId), ["b", "a"]);
  assert.deepEqual(result.flatMap(g => g.stories.map(s => s.id)), ["unread", "read"]);
});
