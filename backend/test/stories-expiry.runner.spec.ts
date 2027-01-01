import { test } from "node:test";
import assert from "node:assert/strict";
import { drainStoriesExpiry } from "../src/cli/stories-expiry.runner";

test("drains full batches until the worker reports the queue is quiescent", async () => {
  const batches = [
    { expired: 4, staleIntents: 1, attempted: 5, deleted: 5, failed: 0, moreMayRemain: true },
    { expired: 2, staleIntents: 0, attempted: 2, deleted: 2, failed: 0, moreMayRemain: false },
  ];
  const requestedSizes: number[] = [];
  const result = await drainStoriesExpiry({
    async runBatch(size) {
      requestedSizes.push(size ?? 50);
      const next = batches.shift();
      if (!next) throw new Error("unexpected extra cleanup batch");
      return next;
    },
  }, 50, 20);

  assert.deepEqual(requestedSizes, [50, 50]);
  assert.deepEqual(result, {
    expired: 6,
    staleIntents: 1,
    attempted: 7,
    deleted: 7,
    failed: 0,
    batches: 2,
    moreMayRemain: false,
  });
});

test("bounds work and reports when more due work may remain", async () => {
  let calls = 0;
  const result = await drainStoriesExpiry({
    async runBatch() {
      calls += 1;
      return { expired: 50, staleIntents: 0, attempted: 50, deleted: 50, failed: 0, moreMayRemain: true };
    },
  }, 50, 3);

  assert.equal(calls, 3);
  assert.equal(result.batches, 3);
  assert.equal(result.expired, 150);
  assert.equal(result.deleted, 150);
  assert.equal(result.moreMayRemain, true);
});

test("aggregates cleanup failures without losing batch accounting", async () => {
  const result = await drainStoriesExpiry({
    async runBatch() {
      return { expired: 1, staleIntents: 0, attempted: 1, deleted: 0, failed: 1, moreMayRemain: false };
    },
  }, 10, 5);

  assert.equal(result.attempted, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.batches, 1);
  assert.equal(result.moreMayRemain, false);
});
