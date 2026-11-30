import test from "node:test";
import assert from "node:assert/strict";
import { generateOtp, hashOtp, verifyOtpHash } from "../src/auth/otp/otp.crypto";
import { normalizeIranianPhone } from "../src/auth/otp/otp.service";

const secret = "test-only-secret-that-is-at-least-32-chars";

test("generates a six-digit OTP including leading zeroes", () => {
  for (let i = 0; i < 100; i++) assert.match(generateOtp(), /^\d{6}$/);
});

test("stores a keyed digest and verifies it without plaintext storage", () => {
  const hash = hashOtp("+989121234567", "012345", secret);
  assert.notEqual(hash, "012345");
  assert.equal(verifyOtpHash("+989121234567", "012345", hash, secret), true);
  assert.equal(verifyOtpHash("+989121234567", "012346", hash, secret), false);
  assert.equal(verifyOtpHash("+989121234568", "012345", hash, secret), false);
});

test("rejects weak hash secrets", () => {
  assert.throws(() => hashOtp("+989121234567", "123456", "weak"));
});

test("normalizes Iranian phone numbers and Persian digits", () => {
  assert.equal(normalizeIranianPhone("09121234567"), "+989121234567");
  assert.equal(normalizeIranianPhone("۰۹۱۲۱۲۳۴۵۶۷"), "+989121234567");
  assert.equal(normalizeIranianPhone("+989121234567"), "+989121234567");
  assert.throws(() => normalizeIranianPhone("12345"));
});
