import { test } from "node:test";
import assert from "node:assert/strict";
import { ConflictException, NotFoundException } from "@nestjs/common";
import { RoleManagementService } from "../src/common/security/role-management.service";
import type { DatabaseService } from "../src/modules/database/database.service";

type QueryResult = { rows: any[]; rowCount: number };
type QueryHandler = (sql: string, values?: unknown[]) => Promise<QueryResult>;

function serviceWithQuery(handler: QueryHandler) {
  const seen: Array<{ sql: string; values?: unknown[] }> = [];
  const database = {
    transaction: async (work: (client: { query: QueryHandler }) => Promise<unknown>) =>
      work({
        query: async (sql: string, values?: unknown[]) => {
          seen.push({ sql, values });
          return handler(sql, values);
        },
      }),
  } as unknown as DatabaseService;
  return { service: new RoleManagementService(database), seen };
}

test("assignment binds the authenticated owner actor and only creates the requested managed role", async () => {
  const fixture = serviceWithQuery(async (sql, values) => {
    if (sql.includes("FROM users")) return { rows: [{ id: "target-1" }], rowCount: 1 };
    if (sql.includes("INSERT INTO user_role_assignments")) {
      assert.deepEqual(values, ["target-1", "finance_manager", "owner-1", "Finance reporting duties"]);
      return {
        rows: [{ id: "assignment-1", user_id: "target-1", role_key: "finance_manager" }],
        rowCount: 1,
      };
    }
    throw new Error("Unexpected query: " + sql);
  });

  const result = await fixture.service.assign(
    "owner-1",
    "target-1",
    "finance_manager",
    " Finance reporting duties ",
  );
  assert.equal(result.status, "assigned");
  assert.equal(result.assignment.id, "assignment-1");
});

test("assignment rejects ineligible target accounts", async () => {
  const fixture = serviceWithQuery(async () => ({ rows: [], rowCount: 0 }));

  await assert.rejects(
    () => fixture.service.assign("owner-1", "target-1", "acquisition_manager", "Referral operations"),
    (error: unknown) => error instanceof NotFoundException,
  );
});

test("duplicate active role is reported as conflict", async () => {
  const fixture = serviceWithQuery(async (sql) => {
    if (sql.includes("FROM users")) return { rows: [{ id: "target-1" }], rowCount: 1 };
    if (sql.includes("INSERT INTO user_role_assignments")) {
      throw Object.assign(new Error("duplicate key"), { code: "23505" });
    }
    throw new Error("Unexpected query: " + sql);
  });

  await assert.rejects(
    () => fixture.service.assign("owner-1", "target-1", "finance_manager", "Reporting access"),
    (error: unknown) => error instanceof ConflictException,
  );
});

test("role revocation records the authenticated actor and reason", async () => {
  const fixture = serviceWithQuery(async (sql, values) => {
    if (sql.includes("SELECT id, user_id, role_key")) {
      return {
        rows: [{ id: "assignment-1", user_id: "target-1", role_key: "finance_manager", revoked_at: null }],
        rowCount: 1,
      };
    }
    if (sql.includes("UPDATE user_role_assignments")) {
      assert.deepEqual(values, ["assignment-1", "owner-1", "Role change approved"]);
      return {
        rows: [{ id: "assignment-1", user_id: "target-1", role_key: "finance_manager", revoked_at: "2026-12-06T00:00:00Z" }],
        rowCount: 1,
      };
    }
    throw new Error("Unexpected query: " + sql);
  });

  const result = await fixture.service.revoke("owner-1", "assignment-1", " Role change approved ");
  assert.equal(result.status, "revoked");
  assert.equal(fixture.seen.length, 2);
});

test("owner cannot be revoked through the ordinary role management API", async () => {
  const fixture = serviceWithQuery(async () => ({
    rows: [{ id: "assignment-1", user_id: "owner-1", role_key: "owner", revoked_at: null }],
    rowCount: 1,
  }));

  await assert.rejects(
    () => fixture.service.revoke("owner-1", "assignment-1", "Owner rotation"),
    (error: unknown) => error instanceof ConflictException,
  );
});
