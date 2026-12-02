import { test } from "node:test";
import assert from "node:assert/strict";
import { AuthService } from "../src/modules/auth/auth.service";
import { DatabaseService } from "../src/modules/database/database.service";
import { PasswordLockoutService } from "../src/modules/auth/password-lockout.service";
import { SessionService } from "../src/modules/auth/session.service";
import { PasswordHasherService } from "../src/modules/auth/password-hasher.service";
import { DeviceCredentialService } from "../src/modules/auth/device-credential.service";

const userId = "d1f6b8f1-8c31-4f2e-8e71-7c5c6e5f91a1";
const input = {
  phone: "+989121234567",
  password: "correct-horse-battery-1",
  installationId: "device-installation-123",
};

function makeService(options: {
  userExists?: boolean;
  verification?: { status: string; lockedUntil?: Date };
  session?: { status: string; sessionId?: string; accessToken?: string; refreshToken?: string; accessExpiresAt?: Date; refreshExpiresAt?: Date };
} = {}) {
  let verificationCalls = 0;
  let sessionCalls = 0;
  let dummyVerificationCalls = 0;
  const database = {
    transaction: async (work: (client: { query: () => Promise<{ rows: Array<{ id: string }> }> }) => Promise<unknown>) =>
      work({ query: async () => ({ rows: options.userExists === false ? [] : [{ id: userId }] }) }),
  } as unknown as DatabaseService;
  const lockout = {
    verifyAttempt: async () => {
      verificationCalls += 1;
      return options.verification ?? { status: "password_verified" };
    },
  } as unknown as PasswordLockoutService;
  const sessions = {
    create: async () => {
      sessionCalls += 1;
      return options.session ?? {
        status: "created",
        sessionId: "8a65e8c1-5f91-4c64-bf58-02d8f8e71a11",
        accessToken: "a".repeat(43),
        refreshToken: "r".repeat(43),
        accessExpiresAt: new Date("2026-12-01T12:15:00.000Z"),
        refreshExpiresAt: new Date("2026-12-31T12:00:00.000Z"),
      };
    },
  } as unknown as SessionService;
  const hasher = {
    verify: async () => { dummyVerificationCalls += 1; return false; },
    hash: async () => 'unused',
  } as unknown as PasswordHasherService;
  return {
    service: new AuthService(database, lockout, sessions, hasher, {} as DeviceCredentialService),
    calls: () => ({ verificationCalls, sessionCalls, dummyVerificationCalls }),
  };
}

test("password login creates a session only after server-side password verification", async () => {
  const { service, calls } = makeService();
  const result = await service.loginWithPassword(input, { ipAddress: "203.0.113.10", userAgent: "test-agent" });
  assert.equal(result.status, "authenticated");
  assert.equal(calls().verificationCalls, 1);
  assert.equal(calls().sessionCalls, 1);
});

test("unknown phone returns invalid credentials after dummy Argon2id work", async () => {
  const { service, calls } = makeService({ userExists: false });
  const result = await service.loginWithPassword(input, { ipAddress: null, userAgent: null });
  assert.deepEqual(result, { status: "invalid_credentials" });
  assert.deepEqual(calls(), { verificationCalls: 0, sessionCalls: 0, dummyVerificationCalls: 1 });
});

test("account without a configured password uses dummy Argon2id work", async () => {
  const { service, calls } = makeService({ verification: { status: "password_not_set" } });
  const result = await service.loginWithPassword(input, { ipAddress: null, userAgent: null });
  assert.deepEqual(result, { status: "invalid_credentials" });
  assert.deepEqual(calls(), { verificationCalls: 1, sessionCalls: 0, dummyVerificationCalls: 1 });
});

test("password lockout is surfaced without creating a session", async () => {
  const lockedUntil = new Date("2026-12-01T17:00:00.000Z");
  const { service, calls } = makeService({ verification: { status: "locked", lockedUntil } });
  const result = await service.loginWithPassword(input, { ipAddress: null, userAgent: null });
  assert.deepEqual(result, { status: "locked", lockedUntil });
  assert.equal(calls().sessionCalls, 0);
});

test("a verified password cannot create a second active session", async () => {
  const { service } = makeService({ session: { status: "session_active" } });
  const result = await service.loginWithPassword(input, { ipAddress: null, userAgent: null });
  assert.deepEqual(result, { status: "session_active" });
});

test("password verification failure does not issue a session", async () => {
  const { service, calls } = makeService({ verification: { status: "invalid_credentials" } });
  const result = await service.loginWithPassword(input, { ipAddress: null, userAgent: null });
  assert.deepEqual(result, { status: "invalid_credentials" });
  assert.equal(calls().sessionCalls, 0);
});
