import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import { ServiceUnavailableException } from "@nestjs/common";
import { RedisThrottlerStorage, type RedisEvalClient } from "../src/common/security/redis-throttler.storage";

test("independent storage instances share one atomic Redis quota", { skip: !process.env.REDIS_URL }, async () => {
  const firstClient = createClient({ url: process.env.REDIS_URL });
  const secondClient = createClient({ url: process.env.REDIS_URL });
  firstClient.on("error", () => undefined);
  secondClient.on("error", () => undefined);
  await Promise.all([firstClient.connect(), secondClient.connect()]);
  try {
    const namespace = "test-" + randomUUID();
    const first = new RedisThrottlerStorage(firstClient as unknown as RedisEvalClient, namespace, "test-redis-hmac-secret-at-least-32-chars");
    const second = new RedisThrottlerStorage(secondClient as unknown as RedisEvalClient, namespace, "test-redis-hmac-secret-at-least-32-chars");
    const firstHit = await first.increment("shared-ip", 30_000, 1, 0, "default");
    const secondHit = await second.increment("shared-ip", 30_000, 1, 0, "default");
    assert.equal(firstHit.isBlocked, false);
    assert.equal(secondHit.isBlocked, true);
    assert.equal(secondHit.totalHits, 1);
    assert.ok(secondHit.timeToBlockExpire > 0);
  } finally {
    await Promise.all([firstClient.quit(), secondClient.quit()]);
  }
});

test("Redis errors fail closed with a controlled 503", async () => {
  const failingClient = {
    eval: async () => { throw new Error("connection refused"); },
    isOpen: false,
  } as unknown as RedisEvalClient;
  const storage = new RedisThrottlerStorage(failingClient, "test", "test-redis-hmac-secret-at-least-32-chars");
  await assert.rejects(
    storage.increment("sensitive-key", 1_000, 1, 0, "default"),
    (error: unknown) => error instanceof ServiceUnavailableException && error.getStatus() === 503,
  );
});

test("concurrent requests across independent storage instances cannot exceed the shared quota", { skip: !process.env.REDIS_URL }, async () => {
  const clients = Array.from({ length: 4 }, () => createClient({ url: process.env.REDIS_URL }));
  for (const client of clients) client.on("error", () => undefined);
  await Promise.all(clients.map((client) => client.connect()));
  try {
    const namespace = "concurrent-test-" + randomUUID();
    const storages = clients.map((client) => new RedisThrottlerStorage(client as unknown as RedisEvalClient, namespace, "test-redis-hmac-secret-at-least-32-chars"));
    const results = await Promise.all(
      Array.from({ length: 24 }, (_, index) =>
        storages[index % storages.length].increment("shared-client", 30_000, 4, 0, "default"),
      ),
    );
    assert.equal(results.filter((result) => !result.isBlocked).length, 4);
    assert.equal(results.filter((result) => result.isBlocked).length, 20);
    assert.ok(results.every((result) => result.totalHits >= 1));
  } finally {
    await Promise.all(clients.map((client) => client.quit()));
  }
});


test("Redis keys do not expose raw client IP or account identifiers", async () => {
  let capturedKeys: string[] = [];
  const fakeClient = {
    eval: async (_script: string, options: { keys: string[]; arguments: string[] }) => {
      capturedKeys = options.keys;
      return [1, 1_000, 0, 0];
    },
    isOpen: false,
  } as unknown as RedisEvalClient;
  const storage = new RedisThrottlerStorage(fakeClient, "test", "test-redis-hmac-secret-at-least-32-chars");
  await storage.increment("203.0.113.42:+989121234567", 1_000, 5, 0, "identity");
  assert.equal(capturedKeys.length, 2);
  assert.ok(capturedKeys.every((key) => key.startsWith("dorehami:rate:")));
  assert.ok(capturedKeys.every((key) => !key.includes("203.0.113.42")));
  assert.ok(capturedKeys.every((key) => !key.includes("+989121234567")));
});
