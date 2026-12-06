import { test } from "node:test";
import assert from "node:assert/strict";
import { ReferralCommissionLedgerService } from "../src/modules/finance/referral-commission-ledger.service";
import type { DatabaseService } from "../src/modules/database/database.service";

type QueryResult = { rows: any[]; rowCount: number };
type QueryHandler = (sql: string, values?: unknown[]) => Promise<QueryResult>;

function serviceWithQuery(handler: QueryHandler) {
  const database = {
    transaction: async (work: (client: { query: QueryHandler }) => Promise<unknown>) =>
      work({ query: handler }),
  } as unknown as DatabaseService;
  return new ReferralCommissionLedgerService(database);
}

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "order-1",
    status: "paid",
    amount_minor: "100000",
    commission_base_amount_minor: "100000",
    currency_code: "IRR",
    acquisition_link_id: "link-1",
    manager_user_id: "manager-1",
    ...overrides,
  };
}

function paymentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "payment-1",
    amount_minor: "100000",
    currency_code: "IRR",
    status: "confirmed",
    verified_at: "2026-12-06T10:00:00.000Z",
    ...overrides,
  };
}

test("records a sale ledger entry from a server-confirmed payment", async () => {
  const inserts: Array<{ sql: string; values?: unknown[] }> = [];
  const service = serviceWithQuery(async (sql, values) => {
    if (sql.includes("FROM subscription_orders o")) return { rows: [orderRow()], rowCount: 1 };
    if (sql.includes("FROM referral_commission_ledger") && sql.includes("event_type = 'sale'")) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes("FROM payment_transactions")) return { rows: [paymentRow()], rowCount: 1 };
    if (sql.includes("INSERT INTO referral_commission_ledger")) {
      inserts.push({ sql, values });
      return { rows: [{ id: "ledger-1" }], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO audit_logs")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });

  assert.deepEqual(await service.recordConfirmedSale("order-1", "payment-1"), {
    recorded: true,
    ledgerEntryId: "ledger-1",
  });
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].values?.[6], 5_000);
  assert.equal(inserts[0].values?.[7], "50000");
  assert.equal(inserts[0].values?.[8], "50000");
  assert.equal(inserts[0].values?.[9], 1_000);
  assert.equal(inserts[0].values?.[10], "5000");
  assert.equal(inserts[0].values?.[11], "45000");
});

test("duplicate sale callback returns the existing ledger entry without creating another", async () => {
  let paymentQueryCalled = false;
  let insertCalled = false;
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("FROM subscription_orders o")) return { rows: [orderRow()], rowCount: 1 };
    if (sql.includes("FROM referral_commission_ledger") && sql.includes("event_type = 'sale'")) {
      return { rows: [{ id: "ledger-existing" }], rowCount: 1 };
    }
    if (sql.includes("FROM payment_transactions")) paymentQueryCalled = true;
    if (sql.includes("INSERT INTO referral_commission_ledger")) insertCalled = true;
    throw new Error("Unexpected query: " + sql);
  });

  assert.deepEqual(await service.recordConfirmedSale("order-1", "payment-1"), {
    recorded: false,
    ledgerEntryId: "ledger-existing",
  });
  assert.equal(paymentQueryCalled, false);
  assert.equal(insertCalled, false);
});

test("unpaid orders cannot create commission ledger entries", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("FROM subscription_orders o")) return { rows: [orderRow({ status: "pending" })], rowCount: 1 };
    if (sql.includes("FROM referral_commission_ledger")) return { rows: [], rowCount: 0 };
    throw new Error("No payment query should run for an unpaid order");
  });

  await assert.rejects(
    () => service.recordConfirmedSale("order-1", "payment-1"),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 409,
  );
});

test("payment must be confirmed and have a server verification timestamp", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("FROM subscription_orders o")) return { rows: [orderRow()], rowCount: 1 };
    if (sql.includes("FROM referral_commission_ledger")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM payment_transactions")) {
      return { rows: [paymentRow({ status: "pending", verified_at: null })], rowCount: 1 };
    }
    throw new Error("Ledger insert must not be reached");
  });

  await assert.rejects(
    () => service.recordConfirmedSale("order-1", "payment-1"),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 409,
  );
});

test("payment amount or currency mismatch blocks commission creation", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("FROM subscription_orders o")) return { rows: [orderRow()], rowCount: 1 };
    if (sql.includes("FROM referral_commission_ledger")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM payment_transactions")) {
      return { rows: [paymentRow({ amount_minor: "99999" })], rowCount: 1 };
    }
    throw new Error("Ledger insert must not be reached");
  });

  await assert.rejects(
    () => service.recordConfirmedSale("order-1", "payment-1"),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 409,
  );
});

test("direct sales assign the full eligible base to Dorehami", async () => {
  let ledgerValues: unknown[] | undefined;
  const service = serviceWithQuery(async (sql, values) => {
    if (sql.includes("FROM subscription_orders o")) {
      return {
        rows: [orderRow({ acquisition_link_id: null, manager_user_id: null })],
        rowCount: 1,
      };
    }
    if (sql.includes("FROM referral_commission_ledger")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM payment_transactions")) return { rows: [paymentRow()], rowCount: 1 };
    if (sql.includes("INSERT INTO referral_commission_ledger")) {
      ledgerValues = values;
      return { rows: [{ id: "ledger-direct" }], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO audit_logs")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });

  assert.deepEqual(await service.recordConfirmedSale("order-1", "payment-1"), {
    recorded: true,
    ledgerEntryId: "ledger-direct",
  });
  assert.equal(ledgerValues?.[6], 0);
  assert.equal(ledgerValues?.[7], "0");
  assert.equal(ledgerValues?.[8], "100000");
  assert.equal(ledgerValues?.[9], 0);
  assert.equal(ledgerValues?.[10], "0");
  assert.equal(ledgerValues?.[11], "0");
});
