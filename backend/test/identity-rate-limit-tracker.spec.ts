import { test } from "node:test";
import assert from "node:assert/strict";
import { getIdentityRateLimitTracker, hasIdentityRateLimitSubject } from "../src/common/security/identity-rate-limit-tracker";

test("identity tracker is stable for the same phone across source IPs", () => {
  const first = getIdentityRateLimitTracker({ body: { phone: "+989121234567" } }, "test-secret-with-at-least-32-characters");
  const second = getIdentityRateLimitTracker({ body: { phone: "+989121234567" } }, "test-secret-with-at-least-32-characters");
  assert.equal(first, second);
});

test("identity tracker is keyed and does not expose raw subject values", () => {
  const phone = "+989121234567";
  const tracker = getIdentityRateLimitTracker({ body: { phone } }, "test-secret-with-at-least-32-characters");
  assert.notEqual(tracker, phone);
  assert.equal(tracker.includes(phone), false);
  assert.notEqual(tracker, getIdentityRateLimitTracker({ body: { phone } }, "another-secret-with-at-least-32-chars"));
});

test("identity tracker separates different subjects and field types", () => {
  const secret = "test-secret-with-at-least-32-characters";
  const phone = getIdentityRateLimitTracker({ body: { phone: "+989121234567" } }, secret);
  const challenge = getIdentityRateLimitTracker({ body: { challengeId: "9f1c8b7a-1234-4a56-9876-123456789012" } }, secret);
  assert.notEqual(phone, challenge);
});

test("missing identity subjects are skipped instead of creating a shared bucket", () => {
  assert.equal(hasIdentityRateLimitSubject({ body: {} }), false);
  assert.equal(hasIdentityRateLimitSubject({}), false);
  assert.throws(() => getIdentityRateLimitTracker({ body: {} }, "test-secret-with-at-least-32-characters"));
});
