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

test("production requires Redis-backed rate limiting", () => {
  assert.throws(() => validateEnvironment({ NODE_ENV: "production", DATABASE_URL: "postgresql://test" }), /REDIS_URL is required/);
  assert.throws(() => validateEnvironment({ NODE_ENV: "production", DATABASE_URL: "postgresql://test", RATE_LIMIT_STORAGE: "memory" }), /Production requires RATE_LIMIT_STORAGE=redis/);
});

test("Redis rate limiting requires an explicit connection URL", () => {
  assert.throws(() => validateEnvironment({ RATE_LIMIT_STORAGE: "redis" }), /REDIS_URL is required/);
  const config = validateEnvironment({ RATE_LIMIT_STORAGE: "redis", REDIS_URL: "redis://localhost:6379" });
  assert.equal(config.RATE_LIMIT_STORAGE, "redis");
});

test("object storage configuration is all-or-nothing and production requires HTTPS", () => {
  const local = validateEnvironment({ NODE_ENV: "development" });
  assert.equal(local.OBJECT_STORAGE_ENDPOINT, undefined);
  assert.throws(() => validateEnvironment({
    NODE_ENV: "development",
    OBJECT_STORAGE_ENDPOINT: "https://objects.example.test",
    OBJECT_STORAGE_BUCKET: "dorehami-evidence",
  }), /must be configured together/);
  assert.throws(() => validateEnvironment({
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://test",
    REDIS_URL: "redis://localhost:6379",
    OBJECT_STORAGE_ENDPOINT: "http://objects.example.test",
    OBJECT_STORAGE_BUCKET: "dorehami-evidence",
    OBJECT_STORAGE_ACCESS_KEY: "test-access",
    OBJECT_STORAGE_SECRET_KEY: "test-secret",
  }), /requires HTTPS/);
  const configured = validateEnvironment({
    NODE_ENV: "development",
    OBJECT_STORAGE_ENDPOINT: "https://objects.example.test/",
    OBJECT_STORAGE_BUCKET: "dorehami-evidence",
    OBJECT_STORAGE_ACCESS_KEY: "test-access",
    OBJECT_STORAGE_SECRET_KEY: "test-secret",
  });
  assert.equal(configured.OBJECT_STORAGE_ENDPOINT, "https://objects.example.test");
  assert.equal(configured.OBJECT_STORAGE_REGION, "us-east-1");
});

test("production private evidence storage requires a configured ClamAV scanner", () => {
  const base = {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://test",
    REDIS_URL: "redis://localhost:6379",
    OBJECT_STORAGE_ENDPOINT: "https://objects.example.test",
    OBJECT_STORAGE_BUCKET: "dorehami-evidence",
    OBJECT_STORAGE_ACCESS_KEY: "test-access",
    OBJECT_STORAGE_SECRET_KEY: "test-secret",
  };
  assert.throws(() => validateEnvironment(base), /CLAMAV_HOST is required/);
  const config = validateEnvironment({ ...base, CLAMAV_HOST: "clamav", CLAMAV_PORT: "3310" });
  assert.equal(config.CLAMAV_HOST, "clamav");
  assert.equal(config.CLAMAV_PORT, 3310);
  assert.equal(config.EVIDENCE_SCAN_INTERVAL_MS, 10_000);
  assert.throws(() => validateEnvironment({ ...base, CLAMAV_HOST: "https://clamav" }), /internal hostname/);
});
