import { strict as assert } from "node:assert";
import { test } from "node:test";
import { MAP_MONETIZATION_DELAY_MS as delay, mapSubscriptionAvailable, recordMapThresholdCrossing } from "../src/map-monetization/eligibility";

test("threshold is crossed only above 200000 qualified users", () => {
  assert.equal(recordMapThresholdCrossing(null, 199999, 1000), null);
  assert.equal(recordMapThresholdCrossing(null, 200000, 1000), null);
  assert.equal(recordMapThresholdCrossing(null, 200001, 1000), 1000);
  assert.equal(recordMapThresholdCrossing(1000, 0, 2000), 1000);
});
test("availability requires elapsed seven days and admin enablement", () => {
  const input = { firstThresholdCrossedAtMs: 1000, nowMs: 1000 + delay, adminEnabled: true };
  assert.equal(mapSubscriptionAvailable(input), true);
  assert.equal(mapSubscriptionAvailable({ ...input, nowMs: input.nowMs - 1 }), false);
  assert.equal(mapSubscriptionAvailable({ ...input, adminEnabled: false }), false);
  assert.equal(mapSubscriptionAvailable({ ...input, firstThresholdCrossedAtMs: null }), false);
  assert.equal(mapSubscriptionAvailable({ ...input, nowMs: 999 }), false);
});
test("invalid inputs fail closed", () => {
  assert.equal(mapSubscriptionAvailable({ firstThresholdCrossedAtMs: 0, nowMs: NaN, adminEnabled: true }), false);
  assert.throws(() => recordMapThresholdCrossing(null, -1, 1000), RangeError);
  assert.throws(() => recordMapThresholdCrossing(null, 1, NaN), RangeError);
});
