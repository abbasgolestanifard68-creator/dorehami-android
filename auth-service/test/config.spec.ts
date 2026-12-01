import test from "node:test";
import assert from "node:assert/strict";
import { validateAuthConfig } from "../src/config";

const validEnv = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/dorehami",
  OTP_HASH_SECRET: "this-is-a-test-secret-with-more-than-32-characters",
};

test("accepts valid PostgreSQL and OTP configuration", () => {
  const config = validateAuthConfig(validEnv);
  assert.equal(config.port, 3100);
  assert.equal(config.databaseUrl, validEnv.DATABASE_URL);
});

test("rejects a missing or weak OTP hash secret", () => {
  assert.throws(() => validateAuthConfig({ DATABASE_URL: validEnv.DATABASE_URL }));
  assert.throws(() => validateAuthConfig({ ...validEnv, OTP_HASH_SECRET: "weak" }));
});

test("rejects unsafe OTP policy values", () => {
  assert.throws(() => validateAuthConfig({ ...validEnv, OTP_MAX_ATTEMPTS: "1000" }));
  assert.throws(() => validateAuthConfig({ ...validEnv, OTP_TTL_SECONDS: "0" }));
  assert.throws(() => validateAuthConfig({ ...validEnv, PORT: "70000" }));
});

test("rejects non-PostgreSQL database URLs", () => {
  assert.throws(() => validateAuthConfig({ ...validEnv, DATABASE_URL: "mysql://localhost/db" }));
});
