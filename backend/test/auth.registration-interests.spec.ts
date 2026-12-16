import { test } from "node:test";
import assert from "node:assert/strict";
import { AuthService } from "../src/modules/auth/auth.service";

test("registration persists the optional bio and selected interests", async () => {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<any> }) => Promise<unknown>) =>
      work({
        query: async (sql: string, values?: unknown[]) => {
          calls.push({ sql, values });
          if (sql.includes("AS eligible")) return { rows: [{ eligible: true }] };
          if (sql.includes("RETURNING id")) return { rows: [{ id: "d1f6b8f1-8c31-4f2e-8e71-7c5c6e5f91a1" }], rowCount: 1 };
          if (sql.includes("user_interests")) return { rows: [], rowCount: 2 };
          return { rows: [], rowCount: 1 };
        },
      }),
  };
  const service = new AuthService(database as any, {} as any, {} as any, { hash: async () => "argon2id-test-hash" } as any, {} as any);
  const result = await service.registerWithUsername({
    firstName: "آزمایش", lastName: "کاربر", username: "profile_test",
    password: "correct-horse-battery-1", dateOfBirth: "1995-08-21",
    bio: "علاقه‌مند به سفر", interests: ["travel", "music"],
    installationId: "device-installation-123", termsAccepted: true, termsVersion: "1.0",
  } as any, { ipAddress: null, userAgent: null });
  assert.equal(result.status, "registered");
  const userInsert = calls.find((call) => call.sql.includes("users"));
  assert.equal(userInsert?.values?.[5], "علاقه‌مند به سفر");
  const interestInsert = calls.find((call) => call.sql.includes("user_interests"));
  assert.deepEqual(interestInsert?.values, ["d1f6b8f1-8c31-4f2e-8e71-7c5c6e5f91a1", ["travel", "music"]]);
});
