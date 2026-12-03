import { test } from "node:test";
import assert from "node:assert/strict";
import { HttpException } from "@nestjs/common";
import { AccountRateLimitGuard, type AccountRateLimitPolicy } from "../src/common/security/account-rate-limit.guard";
import type { ThrottlerStorage } from "@nestjs/throttler";
import type { ConfigService } from "@nestjs/config";
import type { Reflector } from "@nestjs/core";

function makeContext(userId: string | undefined, ip: string) {
  const handler = function protectedAction() {};
  class TestController {}
  const headers: Record<string, string> = {};
  return {
    headers,
    context: {
      getHandler: () => handler,
      getClass: () => TestController,
      switchToHttp: () => ({
        getRequest: () => ({ auth: userId ? { userId, sessionId: "session" } : undefined, ip }),
        getResponse: () => ({ setHeader: (name: string, value: string) => { headers[name] = value; } }),
      }),
    },
  };
}

function makeGuard(result: { totalHits: number; timeToExpire: number; isBlocked: boolean; timeToBlockExpire: number }, captured: string[]) {
  const storage = {
    increment: async (key: string) => { captured.push(key); return result; },
  } as unknown as ThrottlerStorage;
  const config = { getOrThrow: () => "account-rate-limit-test-secret-at-least-32-chars" } as unknown as ConfigService;
  const policy: AccountRateLimitPolicy = { limit: 5, ttl: 60_000 };
  const reflector = { getAllAndOverride: () => policy } as unknown as Reflector;
  return new AccountRateLimitGuard(storage, config, reflector);
}

test("authenticated account quota is stable across IP changes and hides the user ID", async () => {
  const captured: string[] = [];
  const guard = makeGuard({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }, captured);
  await guard.canActivate(makeContext("user-123456", "203.0.113.1").context as never);
  await guard.canActivate(makeContext("user-123456", "198.51.100.2").context as never);
  assert.equal(captured.length, 2);
  assert.equal(captured[0], captured[1]);
  assert.equal(captured[0].includes("user-123456"), false);
});

test("account quota returns HTTP 429 with bounded Retry-After when blocked", async () => {
  const captured: string[] = [];
  const guard = makeGuard({ totalHits: 5, timeToExpire: 60, isBlocked: true, timeToBlockExpire: 22 }, captured);
  const fixture = makeContext("user-123456", "203.0.113.1");
  await assert.rejects(
    guard.canActivate(fixture.context as never),
    (error: unknown) => error instanceof HttpException && error.getStatus() === 429,
  );
  assert.equal(fixture.headers["Retry-After"], "22");
});

test("account quota refuses to run without an authenticated account", async () => {
  const captured: string[] = [];
  const guard = makeGuard({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }, captured);
  await assert.rejects(guard.canActivate(makeContext(undefined, "203.0.113.1").context as never));
  assert.equal(captured.length, 0);
});
