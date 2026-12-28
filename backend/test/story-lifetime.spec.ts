import { strict as assert } from "node:assert";
import { test } from "node:test";
import { STORY_LIFETIME_MS, storyExpiresAt, isStoryWithinLifetime } from "../src/stories/lifetime";

test("story expires exactly 24 hours after creation", () => {
  const created = 1000;
  const expiry = storyExpiresAt(created);
  assert.equal(expiry, created + STORY_LIFETIME_MS);
  assert.equal(isStoryWithinLifetime(created, created - 1), false);
  assert.equal(isStoryWithinLifetime(created, created), true);
  assert.equal(isStoryWithinLifetime(created, expiry - 1), true);
  assert.equal(isStoryWithinLifetime(created, expiry), false);
  assert.equal(isStoryWithinLifetime(created, expiry + 1), false);
});
test("invalid timestamps never make a story visible", () => {
  assert.throws(() => storyExpiresAt(-1), RangeError);
  assert.throws(() => storyExpiresAt(Number.MAX_SAFE_INTEGER), RangeError);
  assert.equal(isStoryWithinLifetime(NaN, 0), false);
  assert.equal(isStoryWithinLifetime(0, NaN), false);
});
