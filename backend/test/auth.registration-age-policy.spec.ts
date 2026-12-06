import { test } from "node:test";
import assert from "node:assert/strict";
import { AuthService } from "../src/modules/auth/auth.service";

test("registration calculates the 18+ cutoff using the Tehran calendar date", async () => {
  const statements: string[] = [];
  let transactionCount = 0;
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<any> }) => Promise<unknown>) => {
      transactionCount += 1;
      return work({
        query: async (sql: string) => {
          statements.push(sql);
          if (sql.includes("AS eligible")) return { rows: [{ eligible: true }] };
          if (sql.includes("FROM acquisition_links")) return { rows: [{ id: "link-first-touch" }], rowCount: 1 };
          if (sql.includes("RETURNING id")) return { rows: [{ id: "d1f6b8f1-8c31-4f2e-8e71-7c5c6e5f91a1" }] };
          return { rows: [], rowCount: 1 };
        },
      });
    },
  };
  const service = new AuthService(
    database as any,
    {} as any,
    {} as any,
    { hash: async () => "argon2id-test-hash" } as any,
    {} as any,
  );
  const result = await service.registerWithUsername({
    firstName: "آزمون",
    lastName: "تهران",
    username: "tehran_test",
    password: "correct-horse-battery-1",
    dateOfBirth: "1995-08-21",
    installationId: "device-installation-123",
    termsAccepted: true,
    termsVersion: "1.0",
    acquisitionLinkCode: "LINK_001",
  } as any, { ipAddress: null, userAgent: null });
  assert.equal(result.status, "registered");
  assert.equal(transactionCount, 2);
  assert.match(statements[0], /AT TIME ZONE 'Asia\/Tehran'/);
});
