import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  decryptRefreshReplay,
  encryptRefreshReplay,
  isValidRefreshIdempotencyKey,
} from "../src/modules/auth/refresh-replay-crypto";

const refreshToken = randomBytes(32).toString("base64url");
const idempotencyKey = randomBytes(32).toString("base64url");

test("refresh replay envelope round-trips without persisting plaintext", () => {
  const plaintext = JSON.stringify({ accessToken: "new-access", refreshToken: "new-refresh" });
  const encrypted = encryptRefreshReplay(plaintext, refreshToken, idempotencyKey);
  assert.equal(encrypted.nonce.length, 12);
  assert.equal(encrypted.authTag.length, 16);
  assert.equal(encrypted.ciphertext.includes(Buffer.from("new-refresh")), false);
  assert.equal(decryptRefreshReplay(encrypted, refreshToken, idempotencyKey), plaintext);
});

test("refresh replay envelope rejects a different idempotency key", () => {
  const encrypted = encryptRefreshReplay("sensitive-response", refreshToken, idempotencyKey);
  const otherKey = randomBytes(32).toString("base64url");
  assert.throws(() => decryptRefreshReplay(encrypted, refreshToken, otherKey));
});

test("refresh replay envelope rejects a different original refresh token", () => {
  const encrypted = encryptRefreshReplay("sensitive-response", refreshToken, idempotencyKey);
  const otherToken = randomBytes(32).toString("base64url");
  assert.throws(() => decryptRefreshReplay(encrypted, otherToken, idempotencyKey));
});

test("refresh replay envelope authenticates ciphertext and associated request identity", () => {
  const encrypted = encryptRefreshReplay("sensitive-response", refreshToken, idempotencyKey);
  const tampered = { ...encrypted, ciphertext: Buffer.from(encrypted.ciphertext) };
  tampered.ciphertext[0] ^= 1;
  assert.throws(() => decryptRefreshReplay(tampered, refreshToken, idempotencyKey));
});

test("idempotency keys must be high-entropy base64url tokens", () => {
  assert.equal(isValidRefreshIdempotencyKey(randomBytes(32).toString("base64url")), true);
  assert.equal(isValidRefreshIdempotencyKey("too-short"), false);
  assert.equal(isValidRefreshIdempotencyKey("a".repeat(43) + "="), false);
});
