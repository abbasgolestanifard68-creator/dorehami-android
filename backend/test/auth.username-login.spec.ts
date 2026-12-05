import { test } from "node:test";
import assert from "node:assert/strict";
import { AuthService } from "../src/modules/auth/auth.service";
import { DatabaseService } from "../src/modules/database/database.service";
import { PasswordLockoutService } from "../src/modules/auth/password-lockout.service";
import { SessionService } from "../src/modules/auth/session.service";
import { PasswordHasherService } from "../src/modules/auth/password-hasher.service";
import { DeviceCredentialService } from "../src/modules/auth/device-credential.service";

const userId = "d1f6b8f1-8c31-4f2e-8e71-7c5c6e5f91a1";
const credentials = {
  username: "Dorehami_User",
  password: "correct-horse-battery-1",
  installationId: "device-installation-123",
};

function makeLoginService(options: { userExists?: boolean; verification?: string; session?: string } = {}) {
  let verificationCalls = 0;
  let sessionCalls = 0;
  let dummyCalls = 0;
  let lookedUpUsername = "";
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: Array<{ id: string }> }> }) => Promise<unknown>) =>
      work({
        query: async (_sql: string, values?: unknown[]) => {
          lookedUpUsername = String(values?.[0] ?? "");
          return { rows: options.userExists === false ? [] : [{ id: userId }] };
        },
      }),
  } as unknown as DatabaseService;
  const lockout = {
    verifyAttempt: async () => {
      verificationCalls += 1;
      return { status: options.verification ?? "password_verified" };
    },
  } as unknown as PasswordLockoutService;
  const sessions = {
    create: async () => {
      sessionCalls += 1;
      return options.session === "active" ? { status: "session_active" } : {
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
    verify: async () => { dummyCalls += 1; return false; },
    hash: async () => "unused",
  } as unknown as PasswordHasherService;
  return {
    service: new AuthService(database, lockout, sessions, hasher, {} as DeviceCredentialService),
    calls: () => ({ verificationCalls, sessionCalls, dummyCalls, lookedUpUsername }),
  };
}

test("username login normalizes case and creates a session after password verification", async () => {
  const { service, calls } = makeLoginService();
  const result = await service.loginWithUsername(credentials, { ipAddress: "203.0.113.10", userAgent: "test-agent" });
  assert.equal(result.status, "authenticated");
  assert.equal(calls().lookedUpUsername, "dorehami_user");
  assert.equal(calls().verificationCalls, 1);
  assert.equal(calls().sessionCalls, 1);
});

test("unknown username returns generic invalid credentials after dummy Argon2id work", async () => {
  const { service, calls } = makeLoginService({ userExists: false });
  const result = await service.loginWithUsername(credentials, { ipAddress: null, userAgent: null });
  assert.deepEqual(result, { status: "invalid_credentials" });
  assert.deepEqual(calls(), {
    verificationCalls: 0,
    sessionCalls: 0,
    dummyCalls: 1,
    lookedUpUsername: "dorehami_user",
  });
});

test("username login surfaces account lockout without issuing a session", async () => {
  const { service, calls } = makeLoginService({ verification: "locked" });
  const result = await service.loginWithUsername(credentials, { ipAddress: null, userAgent: null });
  assert.equal(result.status, "locked");
  assert.equal(calls().sessionCalls, 0);
});

test("username login does not create a second active session", async () => {
  const { service, calls } = makeLoginService({ session: "active" });
  const result = await service.loginWithUsername(credentials, { ipAddress: null, userAgent: null });
  assert.deepEqual(result, { status: "session_active" });
  assert.equal(calls().sessionCalls, 1);
});
