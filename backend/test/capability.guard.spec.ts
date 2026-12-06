import { test } from "node:test";
import assert from "node:assert/strict";
import { CapabilityGuard } from "../src/common/security/capability.guard";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { Reflector } from "@nestjs/core";
import type { ExecutionContext } from "@nestjs/common";

type QueryHandler = (sql: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount: number }>;

function makeGuard(required: string[], handler: QueryHandler) {
  let queryCount = 0;
  const database = {
    transaction: async (work: (client: { query: QueryHandler }) => Promise<unknown>) =>
      work({
        query: async (sql: string, values?: unknown[]) => {
          queryCount += 1;
          return handler(sql, values);
        },
      }),
  } as unknown as DatabaseService;
  const reflector = {
    getAllAndOverride: () => required,
  } as unknown as Reflector;
  return { guard: new CapabilityGuard(reflector, database), queryCount: () => queryCount };
}

function context(userId?: string): ExecutionContext {
  const request = userId ? { auth: { userId, sessionId: "session-1" } } : {};
  return {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

test("routes with no declared capabilities do not query role storage", async () => {
  const instance = makeGuard([], async () => ({ rows: [], rowCount: 0 }));
  assert.equal(await instance.guard.canActivate(context()), true);
  assert.equal(instance.queryCount(), 0);
});

test("capability checks are scoped to the authenticated user and require every capability", async () => {
  const instance = makeGuard(
    ["finance.dashboard.read_all", "finance.reports.export_all"],
    async (sql, values) => {
      assert.ok(sql.includes("ura.user_id = $1"));
      assert.deepEqual(values, ["finance-user-1"]);
      return {
        rows: [
          { capability_key: "finance.dashboard.read_all" },
          { capability_key: "finance.reports.export_all" },
        ],
        rowCount: 2,
      };
    },
  );

  assert.equal(await instance.guard.canActivate(context("finance-user-1")), true);
  assert.equal(instance.queryCount(), 1);
});

test("missing capability is denied with forbidden", async () => {
  const instance = makeGuard(
    ["finance.dashboard.read_all", "finance.invoices.issue"],
    async () => ({
      rows: [{ capability_key: "finance.dashboard.read_all" }],
      rowCount: 1,
    }),
  );

  await assert.rejects(
    () => instance.guard.canActivate(context("finance-user-1")),
    (error: unknown) =>
      typeof error === "object" && error !== null && "getStatus" in error &&
      typeof error.getStatus === "function" && error.getStatus() === 403,
  );
});

test("missing authenticated identity is rejected before role lookup", async () => {
  const instance = makeGuard(["finance.dashboard.read_all"], async () => {
    throw new Error("The database must not be queried for an unauthenticated request");
  });

  await assert.rejects(
    () => instance.guard.canActivate(context()),
    (error: unknown) =>
      typeof error === "object" && error !== null && "getStatus" in error &&
      typeof error.getStatus === "function" && error.getStatus() === 401,
  );
});

test("database authorization errors propagate and do not fail open", async () => {
  const instance = makeGuard(["finance.dashboard.read_all"], async () => {
    throw new Error("Database unavailable");
  });

  await assert.rejects(
    () => instance.guard.canActivate(context("user-1")),
    /Database unavailable/,
  );
});
