import { strict as assert } from "node:assert";
import { test } from "node:test";
import { groupAuthorizedStories, type AuthorizedStory } from "../src/stories/feed-presentation";
import { STORY_LIFETIME_MS } from "../src/stories/lifetime";

const story = (id: string, ownerId: string, publishedAtMs: number): AuthorizedStory => ({
  id, ownerId, ownerDisplayName: ownerId, publishedAtMs, mediaType: "image/png", viewedByMe: false,
});

test("groups authorized stories and sorts within each owner", () => {
  const groups = groupAuthorizedStories([story("b", "u", 20), story("a", "u", 10), story("c", "v", 15)], 30);
  assert.deepEqual(groups.map(g => g.ownerId), ["u", "v"]);
  assert.deepEqual(groups[0].stories.map(s => s.id), ["a", "b"]);
  assert.equal(groups[0].stories[0].expiresAtMs, 10 + STORY_LIFETIME_MS);
});

test("expired and future stories are excluded at the exact boundary", () => {
  const rows = [story("expired", "u", 10), story("future", "v", 20 + STORY_LIFETIME_MS)];
  assert.deepEqual(groupAuthorizedStories(rows, 10 + STORY_LIFETIME_MS), []);
});

test("projection does not forward extra storage fields", () => {
  const row = { ...story("a", "u", 10), objectKey: "private", objectVersionId: "private" };
  const item = groupAuthorizedStories([row], 11)[0].stories[0];
  assert.deepEqual(Object.keys(item).sort(), ["id", "publishedAtMs", "expiresAtMs", "mediaType", "viewedByMe"].sort());
});
