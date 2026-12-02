import { test } from "node:test";
import assert from "node:assert/strict";
import { validateEnvironment } from "../src/config/environment";

test("environment defaults are safe for local development", () => {
  const config = validateEnvironment({ NODE_ENV: "development" });
  assert.equal(config.PORT, 3000);
  assert.equal(config.DATABASE_SSL, false);
  assert.equal(config.TRUST_PROXY, false);
  assert.equal(config.TRUST_PROXY_HOPS, 0);
  assert.equal(config.DB_POOL_MAX, 10);
});

test("production requires a database URL", () => {
  assert.throws(() => validateEnvironment({ NODE_ENV: "production" }), /DATABASE_URL is required/);
});

test("invalid port and invalid boolean are rejected at startup", () => {
  assert.throws(() => validateEnvironment({ PORT: "70000" }), /PORT must be an integer/);
  assert.throws(() => validateEnvironment({ TRUST_PROXY: "yes" }), /TRUST_PROXY must be true or false/);
});

test("app versions must be explicit numeric semantic versions", () => {
  assert.throws(() => validateEnvironment({ MIN_SUPPORTED_APP_VERSION: "latest" }), /semantic version/);
  assert.throws(() => validateEnvironment({ MIN_SUPPORTED_APP_VERSION: "2.0.0", LATEST_APP_VERSION: "1.9.9" }), /cannot be greater/);
});

test("trusted proxy hops are explicit, bounded, and preserve the legacy single-proxy setting", () => {
  assert.equal(validateEnvironment({ TRUST_PROXY: "true" }).TRUST_PROXY_HOPS, 1);
  assert.equal(validateEnvironment({ TRUST_PROXY_HOPS: "2" }).TRUST_PROXY_HOPS, 2);
  assert.equal(validateEnvironment({ TRUST_PROXY: "true", TRUST_PROXY_HOPS: "0" }).TRUST_PROXY_HOPS, 0);
  assert.throws(() => validateEnvironment({ TRUST_PROXY_HOPS: "6" }), /TRUST_PROXY_HOPS must be an integer/);
});
