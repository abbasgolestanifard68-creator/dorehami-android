import { test } from "node:test";
import assert from "node:assert/strict";
import { AuthController } from "../src/modules/auth/auth.controller";

test("legacy phone-based password setup is permanently disabled", async () => {
  const controller = new AuthController({
    setPassword: async () => { throw new Error("legacy service must not be called"); },
  } as any);
  await assert.rejects(
    () => controller.passwordSetup(),
    (error: unknown) => {
      assert.equal((error as { getStatus?: () => number }).getStatus?.(), 410);
      assert.equal((error as { response?: { code?: string } }).response?.code, "LEGACY_AUTH_DISABLED");
      return true;
    },
  );
});

test("legacy phone-based password login is permanently disabled", async () => {
  const controller = new AuthController({
    loginWithPassword: async () => { throw new Error("legacy service must not be called"); },
  } as any);
  await assert.rejects(
    () => controller.passwordLogin(),
    (error: unknown) => {
      assert.equal((error as { getStatus?: () => number }).getStatus?.(), 410);
      assert.equal((error as { response?: { code?: string } }).response?.code, "LEGACY_AUTH_DISABLED");
      return true;
    },
  );
});
