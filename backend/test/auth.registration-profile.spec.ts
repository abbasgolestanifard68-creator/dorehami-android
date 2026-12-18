import { test } from "node:test";
import assert from "node:assert/strict";
import { ConflictException } from "@nestjs/common";
import { AuthService } from "../src/modules/auth/auth.service";

test("registration persists normalized profile data and optional Instagram handle", async () => {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  let tx = 0;
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<any> }) => Promise<unknown>) => {
      tx++;
      return work({
        query: async (sql: string, values?: unknown[]) => {
          calls.push({ sql, values });
          if (sql.includes("AS eligible")) return { rows: [{ eligible: true }] };
          if (sql.includes("RETURNING id")) return { rows: [{ id: "d1f6b8f1-8c31-4f2e-8e71-7c5c6e5f91a1" }], rowCount: 1 };
          return { rows: [], rowCount: 1 };
        },
      });
    },
  };
  const service = new AuthService(database as any, {} as any, {} as any, { hash: async () => "argon2id-test-hash" } as any, {} as any);
  const result = await service.registerWithUsername({
    firstName: " علی ",
    lastName: " رضایی ",
    username: "Dorehami_User",
    gender: "male",
    instagramId: "@Ali.User",
    password: "correct-horse-battery-1",
    dateOfBirth: "1995-08-21",
    installationId: "device-installation-123",
    termsAccepted: true,
    termsVersion: "1.0",
  } as any, { ipAddress: null, userAgent: null });
  assert.equal(result.status, "registered");
  const insert = calls.find(x => x.sql.includes("INSERT INTO users"));
  assert.ok(insert);
  assert.deepEqual(insert?.values?.slice(0, 5), ["dorehami_user", "علی", "رضایی", "male", "ali.user"]);
});

test("registration atomically locks a one-time referral attribution to the new account", async () => {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const userId = "d1f6b8f1-8c31-4f2e-8e71-7c5c6e5f91a1";
  const managerId = "a2f7c9e2-9d42-5f3f-9f82-8d6d7f6a02b2";
  const linkId = "b3a8d0f3-0e53-6a40-a093-9e7e8a7b13c3";
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<any> }) => Promise<unknown>) =>
      work({
        query: async (sql: string, values?: unknown[]) => {
          calls.push({ sql, values });
          if (sql.includes("AS eligible")) return { rows: [{ eligible: true }] };
          if (sql.includes("INSERT INTO users")) return { rows: [{ id: userId }], rowCount: 1 };
          if (sql.includes("FROM acquisition_links")) return { rows: [{ id: linkId, manager_user_id: managerId }] };
          return { rows: [], rowCount: 1 };
        },
      }),
  };
  const service = new AuthService(database as any, {} as any, {} as any, { hash: async () => "argon2id-test-hash" } as any, {} as any);
  const result = await service.registerWithUsername({
    firstName: "علی",
    lastName: "رضایی",
    username: "referred_user",
    password: "correct-horse-battery-1",
    dateOfBirth: "1995-08-21",
    installationId: "device-installation-123",
    termsAccepted: true,
    termsVersion: "1.0",
    referralCode: "AbCdEf_1234",
  } as any, { ipAddress: null, userAgent: null });
  assert.equal(result.status, "registered");
  const attribution = calls.find(x => x.sql.includes("INSERT INTO referral_attributions"));
  assert.ok(attribution);
  assert.deepEqual(attribution?.values, [userId, linkId, managerId]);
  assert.ok(calls.some(x => x.sql.includes("acquisition.referral.attributed")));
});

test("registration rejects an invalid referral code without committing an account", async () => {
  let accountInsertAttempted = false;
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<any> }) => Promise<unknown>) =>
      work({
        query: async (sql: string) => {
          if (sql.includes("AS eligible")) return { rows: [{ eligible: true }] };
          if (sql.includes("INSERT INTO users")) {
            accountInsertAttempted = true;
            return { rows: [{ id: "d1f6b8f1-8c31-4f2e-8e71-7c5c6e5f91a1" }], rowCount: 1 };
          }
          if (sql.includes("FROM acquisition_links")) return { rows: [] };
          return { rows: [], rowCount: 1 };
        },
      }),
  };
  const service = new AuthService(database as any, {} as any, {} as any, { hash: async () => "argon2id-test-hash" } as any, {} as any);
  await assert.rejects(
    () => service.registerWithUsername({
      firstName: "علی",
      lastName: "رضایی",
      username: "invalid_referral",
      password: "correct-horse-battery-1",
      dateOfBirth: "1995-08-21",
      installationId: "device-installation-123",
      termsAccepted: true,
      termsVersion: "1.0",
      referralCode: "Unknown_123",
    } as any, { ipAddress: null, userAgent: null }),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(accountInsertAttempted, true);
});
