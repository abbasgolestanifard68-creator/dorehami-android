import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getIdentityRateLimitTracker,
  getInstallationRateLimitTracker,
  hasIdentityRateLimitSubject,
  hasInstallationRateLimitSubject,
} from "../src/common/security/identity-rate-limit-tracker";

const secret = "test-secret-with-at-least-32-characters";

test("identity tracker is stable for the same phone across source IPs", () => {
  const first = getIdentityRateLimitTracker({ body: { phone: "+989121234567" } }, secret);
  const second = getIdentityRateLimitTracker({ body: { phone: "+989121234567" } }, secret);
  assert.equal(first, second);
});

test("identity tracker is keyed and does not expose raw subject values", () => {
  const phone = "+989121234567";
  const tracker = getIdentityRateLimitTracker({ body: { phone } }, secret);
  assert.notEqual(tracker, phone);
  assert.equal(tracker.includes(phone), false);
  assert.notEqual(tracker, getIdentityRateLimitTracker({ body: { phone } }, "another-secret-with-at-least-32-characters"));
});

test("identity tracker separates different subjects and field types", () => {
  const phone = getIdentityRateLimitTracker({ body: { phone: "+989121234567" } }, secret);
  const challenge = getIdentityRateLimitTracker({ body: { challengeId: "9f1c8b7a-1234-4a56-9876-123456789012" } }, secret);
  assert.notEqual(phone, challenge);
});

test("installation tracker is independent from account and challenge trackers", () => {
  const phone = getIdentityRateLimitTracker({ body: { phone: "+989121234567", installationId: "install-12345678" } }, secret);
  const installation = getInstallationRateLimitTracker({ body: { phone: "+989121234567", installationId: "install-12345678" } }, secret);
  assert.notEqual(phone, installation);
  assert.equal(installation, getInstallationRateLimitTracker({ body: { installationId: "install-12345678" } }, secret));
});

test("missing identity subjects are skipped instead of creating a shared bucket", () => {
  assert.equal(hasIdentityRateLimitSubject({ body: {} }), false);
  assert.equal(hasIdentityRateLimitSubject({}), false);
  assert.throws(() => getIdentityRateLimitTracker({ body: {} }, secret));
});

test("missing installation IDs are skipped instead of creating a shared bucket", () => {
  assert.equal(hasInstallationRateLimitSubject({ body: {} }), false);
  assert.equal(hasInstallationRateLimitSubject({}), false);
  assert.throws(() => getInstallationRateLimitTracker({ body: {} }, secret));
});


test("username identity tracker is case-insensitive and does not expose the username", () => {
  const lower = getIdentityRateLimitTracker({ body: { username: "Dorehami_User" } }, secret);
  const upper = getIdentityRateLimitTracker({ body: { username: "dorehami_user" } }, secret);
  assert.equal(lower, upper);
  assert.equal(lower.includes("dorehami_user"), false);
  assert.notEqual(lower, getIdentityRateLimitTracker({ body: { username: "another_user" } }, secret));
});

test("username is a supported identity subject for registration and login throttling", () => {
  assert.equal(hasIdentityRateLimitSubject({ body: { username: "dorehami_user" } }), true);
  assert.equal(
    getIdentityRateLimitTracker({ body: { username: "dorehami_user", installationId: "install-12345678" } }, secret),
    getIdentityRateLimitTracker({ body: { username: "DOREHAMI_USER" } }, secret),
  );
});
