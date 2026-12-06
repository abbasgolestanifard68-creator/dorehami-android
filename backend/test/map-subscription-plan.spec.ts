import { test } from "node:test";
import assert from "node:assert/strict";
import { ConflictException } from "@nestjs/common";
import { MapSubscriptionPlanService } from "../src/modules/finance/map-subscription-plan.service";
import type { DatabaseService } from "../src/modules/database/database.service";

type QueryResult = { rows: any[]; rowCount: number };
type QueryHandler = (sql: string, values?: unknown[]) => Promise<QueryResult>;

function fixture(handler: QueryHandler) {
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
  return { service: new MapSubscriptionPlanService(database), seen };
}

const basePlan = {
  id: "plan-3m-v3",
  product_code: "map_subscription",
  duration_months: 3,
  version: 3,
  amount_minor: "1250000",
  vat_amount_minor: "100000",
  commission_base_amount_minor: "1080000",
  currency_code: "IRR",
  is_enabled: true,
  valid_from: "2026-12-06T12:00:00.000Z",
  valid_until: null,
};

test("owner plan version snapshots total price, VAT and explicit commission base", async () => {
  let insertedValues: unknown[] | undefined;
  let previousPlanRetired = false;
  const f = fixture(async (sql, values) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("COALESCE(MAX(version)")) return { rows: [{ next_version: 3 }], rowCount: 1 };
    if (sql.includes("UPDATE map_subscription_plans")) {
      previousPlanRetired = true;
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO map_subscription_plans")) {
      insertedValues = values;
      return { rows: [basePlan], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO audit_logs")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected SQL: " + sql);
  });

  const result = await f.service.createVersion("owner-1", {
    durationMonths: 3,
    amountMinor: "1250000",
    vatAmountMinor: "100000",
    commissionBaseAmountMinor: "1080000",
    currencyCode: "IRR",
    enabled: true,
    reason: "Approved map subscription price",
  });

  assert.equal(result.status, "created");
  assert.equal(result.plan.version, 3);
  assert.equal(previousPlanRetired, true);
  assert.equal(insertedValues?.[1], "1250000");
  assert.equal(insertedValues?.[2], "100000");
  assert.equal(insertedValues?.[3], "1080000");
  assert.equal(insertedValues?.[5], true);
  assert.equal(insertedValues?.[6], 3);
});

test("a disabled plan version is created without changing the active version", async () => {
  let activePlanUpdateCalled = false;
  const f = fixture(async (sql) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("COALESCE(MAX(version)")) return { rows: [{ next_version: 4 }], rowCount: 1 };
    if (sql.includes("UPDATE map_subscription_plans")) {
      activePlanUpdateCalled = true;
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO map_subscription_plans")) {
      return { rows: [{ ...basePlan, version: 4, is_enabled: false }], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO audit_logs")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected SQL: " + sql);
  });

  const result = await f.service.createVersion("owner-1", {
    durationMonths: 3,
    amountMinor: "1300000",
    commissionBaseAmountMinor: "1150000",
    enabled: false,
    reason: "Prepare next reviewed price",
  });

  assert.equal(result.plan.version, 4);
  assert.equal(result.plan.is_enabled, false);
  assert.equal(activePlanUpdateCalled, false);
});

test("invalid VAT or commission base is rejected before database access", async () => {
  const f = fixture(async () => {
    throw new Error("Database must not be queried for an invalid plan");
  });

  await assert.rejects(
    () => f.service.createVersion("owner-1", {
      durationMonths: 6,
      amountMinor: "1000",
      vatAmountMinor: "1200",
      commissionBaseAmountMinor: "900",
      enabled: false,
      reason: "Invalid VAT amount",
    }),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(f.seen.length, 0);
});

test("plan disable is one-way and produces an audit record", async () => {
  let updateValues: unknown[] | undefined;
  let auditValues: unknown[] | undefined;
  const f = fixture(async (sql, values) => {
    if (sql.includes("FROM map_subscription_plans") && sql.includes("FOR UPDATE")) {
      return { rows: [basePlan], rowCount: 1 };
    }
    if (sql.includes("UPDATE map_subscription_plans")) {
      updateValues = values;
      return { rows: [{ ...basePlan, is_enabled: false, valid_until: "2026-12-06T12:10:00.000Z" }], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO audit_logs")) {
      auditValues = values;
      return { rows: [], rowCount: 1 };
    }
    throw new Error("Unexpected SQL: " + sql);
  });

  const result = await f.service.disable("owner-1", "plan-3m-v3", "Pause map subscription sales");

  assert.equal(result.status, "disabled");
  assert.deepEqual(updateValues, ["plan-3m-v3"]);
  assert.equal(auditValues?.[0], "owner-1");
  assert.equal(auditValues?.[1], "plan-3m-v3");
  assert.ok(String(auditValues?.[2]).includes("Pause map subscription sales"));
});

test("disabling an already disabled plan is idempotent", async () => {
  const f = fixture(async (sql) => {
    if (sql.includes("FROM map_subscription_plans") && sql.includes("FOR UPDATE")) {
      return { rows: [{ ...basePlan, is_enabled: false }], rowCount: 1 };
    }
    throw new Error("No update should run for an already disabled plan");
  });

  const result = await f.service.disable("owner-1", "plan-3m-v3", "Already paused");
  assert.equal(result.status, "already_disabled");
  assert.equal(f.seen.length, 1);
});


test("available plan listing returns only server-enabled plans and keeps exact integer Rial strings", async () => {
  let sqlSeen = "";
  const f = fixture(async (sql) => {
    sqlSeen = sql;
    return {
      rows: [{
        duration_months: 3,
        version: 5,
        amount_minor: "1500000",
        vat_amount_minor: "120000",
        currency_code: "IRR",
      }],
      rowCount: 1,
    };
  });

  const result = await f.service.listAvailable();

  assert.ok(sqlSeen.includes("is_enabled = true"));
  assert.ok(sqlSeen.includes("valid_from <= now()"));
  assert.ok(sqlSeen.includes("valid_until IS NULL OR valid_until > now()"));
  assert.deepEqual(result, {
    currencyUnit: "IRR",
    currencyDisplay: "Rial",
    plans: [{
      durationMonths: 3,
      version: 5,
      amountMinor: "1500000",
      vatAmountMinor: "120000",
      currencyCode: "IRR",
    }],
  });
});
