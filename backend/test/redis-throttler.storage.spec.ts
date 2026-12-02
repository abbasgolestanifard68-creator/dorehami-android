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
    const first = new RedisThrottlerStorage(firstClient as unknown as RedisEvalClient, namespace);
    const second = new RedisThrottlerStorage(secondClient as unknown as RedisEvalClient, namespace);
    const firstHit = await first.increment("shared-ip", 30_000, 1, 0, "default");
    const secondHit = await second.increment("shared-ip", 30_000, 1, 0, "default");
    assert.equal(firstHit.isBlocked, false);
    assert.equal(secondHit.isBlocked, true);
    assert.equal(secondHit.totalHits, 2);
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
  const storage = new RedisThrottlerStorage(failingClient, "test");
  await assert.rejects(
    storage.increment("sensitive-key", 1_000, 1, 0, "default"),
    (error: unknown) => error instanceof ServiceUnavailableException && error.getStatus() === 503,
  );
});
