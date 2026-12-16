import { test } from "node:test";
import assert from "node:assert/strict";
import { CapabilitiesGuard } from "../src/modules/authorization/capabilities.guard";
import type { AuthorizationService } from "../src/modules/authorization/authorization.service";
import type { Reflector } from "@nestjs/core";
import type { ExecutionContext } from "@nestjs/common";

function contextFor(request: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

test("capabilities guard ignores client-supplied roles and trusts only authorization service", async () => {
  let checkedUserId = "";
  const reflector = {
    getAllAndOverride: () => ["finance.read"],
  } as unknown as Reflector;
  const authorization = {
    hasAllCapabilities: async (userId: string) => {
      checkedUserId = userId;
      return false;
    },
  } as unknown as AuthorizationService;
  const guard = new CapabilitiesGuard(reflector, authorization);
  const request = {
    auth: { userId: "verified-user-id", sessionId: "verified-session-id" },
    role: "owner",
    capabilities: ["finance.read", "subscription.plan.manage"],
  };
  await assert.rejects(
    () => guard.canActivate(contextFor(request)),
    (error: unknown) => {
      assert.equal((error as { response?: { code?: string } }).response?.code, "INSUFFICIENT_CAPABILITY");
      return true;
    },
  );
  assert.equal(checkedUserId, "verified-user-id");
});

test("capabilities guard fails closed when the authorization database is unavailable", async () => {
  const reflector = {
    getAllAndOverride: () => ["finance.read"],
  } as unknown as Reflector;
  const authorization = {
    hasAllCapabilities: async () => { throw new Error("database unavailable"); },
  } as unknown as AuthorizationService;
  const guard = new CapabilitiesGuard(reflector, authorization);
  await assert.rejects(
    () => guard.canActivate(contextFor({ auth: { userId: "verified-user-id", sessionId: "session" } })),
    (error: unknown) => {
      assert.equal((error as { response?: { code?: string } }).response?.code, "AUTHORIZATION_UNAVAILABLE");
      return true;
    },
  );
});

test("capabilities guard requires an authenticated identity when metadata is present", async () => {
  const reflector = {
    getAllAndOverride: () => ["finance.read"],
  } as unknown as Reflector;
  const authorization = {
    hasAllCapabilities: async () => true,
  } as unknown as AuthorizationService;
  const guard = new CapabilitiesGuard(reflector, authorization);
  await assert.rejects(
    () => guard.canActivate(contextFor({ capabilities: ["finance.read"] })),
    (error: unknown) => {
      assert.equal((error as { response?: { code?: string } }).response?.code, "UNAUTHENTICATED");
      return true;
    },
  );
});
