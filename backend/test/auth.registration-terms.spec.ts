import { test } from "node:test";
import assert from "node:assert/strict";
import { AuthService } from "../src/modules/auth/auth.service";

test("registration consent is mandatory before account creation", async () => {
  const service = new AuthService(
    { transaction: async () => { throw new Error("database must not be touched"); } } as any,
    {} as any, {} as any,
    { hash: async () => "unused" } as any,
    {} as any,
  );
  const result = await service.registerWithUsername({
    username: "tester", password: "correct-horse-battery-1",
    dateOfBirth: "1995-08-21", installationId: "device-installation-123",
    termsAccepted: false, termsVersion: "1.0",
  } as any, { ipAddress: null, userAgent: null });
  assert.deepEqual(result, { status: "terms_not_accepted" });
});
