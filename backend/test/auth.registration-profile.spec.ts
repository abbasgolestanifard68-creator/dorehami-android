import { test } from "node:test";
import assert from "node:assert/strict";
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
