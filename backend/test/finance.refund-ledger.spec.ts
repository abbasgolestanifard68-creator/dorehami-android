import { test } from "node:test";
import assert from "node:assert/strict";
import { ConflictException } from "@nestjs/common";
import { ReferralCommissionLedgerService } from "../src/modules/finance/referral-commission-ledger.service";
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
  return { service: new ReferralCommissionLedgerService(database), seen };
}

function refundRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "refund-1",
    order_id: "order-1",
    payment_transaction_id: "payment-1",
    amount_minor: "50000",
    currency_code: "IRR",
    status: "confirmed",
    confirmed_at: "2026-12-06T11:00:00.000Z",
    ...overrides,
  };
}

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "order-1",
    amount_minor: "100000",
    commission_base_amount_minor: "100000",
    currency_code: "IRR",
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

function saleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "sale-ledger-1",
    manager_user_id: "manager-1",
    acquisition_link_id: "link-1",
    manager_share_rate_bps: 5_000,
    manager_tax_rate_bps: 1_000,
    ...overrides,
  };
}

function confirmedRefundHandler(options: {
  refund?: Record<string, unknown>;
  order?: Record<string, unknown>;
  payment?: Record<string, unknown>;
  sale?: Record<string, unknown> | null;
  refundedTotal?: string;
  priorRefundedTotal?: string;
  onInsert?: (values?: unknown[]) => void;
  onOrderUpdate?: (values?: unknown[]) => void;
} = {}): QueryHandler {
  return async (sql, values) => {
    if (sql.includes("SELECT order_id FROM payment_refunds")) {
      return { rows: [{ order_id: "order-1" }], rowCount: 1 };
    }
    if (sql.includes("FROM subscription_orders") && sql.includes("FOR UPDATE")) {
      return { rows: [orderRow(options.order)], rowCount: 1 };
    }
    if (sql.includes("FROM payment_refunds r") && sql.includes("FOR UPDATE")) {
      return { rows: [refundRow(options.refund)], rowCount: 1 };
    }
    if (sql.includes("FROM referral_commission_ledger") && sql.includes("WHERE refund_id")) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes("FROM payment_transactions")) {
      return { rows: [paymentRow(options.payment)], rowCount: 1 };
    }
    if (sql.includes("event_type = 'sale'")) {
      return options.sale === null
        ? { rows: [], rowCount: 0 }
        : { rows: [saleRow(options.sale)], rowCount: 1 };
    }
    if (sql.includes("SUM(amount_minor)") && sql.includes("FROM payment_refunds")) {
      return {
        rows: [{
          prior_refunded_amount_minor: options.priorRefundedTotal ?? "0",
          total_refunded_amount_minor: options.refundedTotal ?? "50000",
        }],
        rowCount: 1,
      };
    }
    if (sql.includes("INSERT INTO referral_commission_ledger")) {
      options.onInsert?.(values);
      return { rows: [{ id: "refund-ledger-1" }], rowCount: 1 };
    }
    if (sql.includes("UPDATE subscription_orders")) {
      options.onOrderUpdate?.(values);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO audit_logs")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  };
}

test("partial refund creates a negative ledger event and deducts the manager's share proportionally", async () => {
  let ledgerValues: unknown[] | undefined;
  let orderValues: unknown[] | undefined;
  const fixture = serviceWithQuery(confirmedRefundHandler({
    refundedTotal: "50000",
    onInsert: (values) => { ledgerValues = values; },
    onOrderUpdate: (values) => { orderValues = values; },
  }));

  const result = await fixture.service.recordConfirmedRefund("refund-1");

  assert.deepEqual(result, { recorded: true, ledgerEntryId: "refund-ledger-1" });
  assert.equal(ledgerValues?.[4], "refund:refund-1");
  assert.equal(ledgerValues?.[5], "-50000");
  assert.equal(ledgerValues?.[7], 5_000);
  assert.equal(ledgerValues?.[8], "-25000");
  assert.equal(ledgerValues?.[9], "-25000");
  assert.equal(ledgerValues?.[10], 1_000);
  assert.equal(ledgerValues?.[11], "-2500");
  assert.equal(ledgerValues?.[12], "-22500");
  assert.deepEqual(orderValues, ["order-1", "50000", "100000"]);
});

test("duplicate refund processing is idempotent and does not read payment data again", async () => {
  let paymentRead = false;
  const fixture = serviceWithQuery(async (sql) => {
    if (sql.includes("SELECT order_id FROM payment_refunds")) {
      return { rows: [{ order_id: "order-1" }], rowCount: 1 };
    }
    if (sql.includes("FROM subscription_orders") && sql.includes("FOR UPDATE")) {
      return { rows: [orderRow()], rowCount: 1 };
    }
    if (sql.includes("FROM payment_refunds r") && sql.includes("FOR UPDATE")) {
      return { rows: [refundRow()], rowCount: 1 };
    }
    if (sql.includes("WHERE refund_id")) {
      return { rows: [{ id: "refund-ledger-existing" }], rowCount: 1 };
    }
    if (sql.includes("FROM payment_transactions")) paymentRead = true;
    throw new Error("Unexpected query: " + sql);
  });

  assert.deepEqual(await fixture.service.recordConfirmedRefund("refund-1"), {
    recorded: false,
    ledgerEntryId: "refund-ledger-existing",
  });
  assert.equal(paymentRead, false);
});

test("unconfirmed refunds cannot change the ledger", async () => {
  let insertCalled = false;
  const fixture = serviceWithQuery(confirmedRefundHandler({
    refund: { status: "pending", confirmed_at: null },
    onInsert: () => { insertCalled = true; },
  }));

  await assert.rejects(
    () => fixture.service.recordConfirmedRefund("refund-1"),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(insertCalled, false);
});

test("refund totals above the paid order amount are rejected", async () => {
  let insertCalled = false;
  const fixture = serviceWithQuery(confirmedRefundHandler({
    refundedTotal: "110000",
    onInsert: () => { insertCalled = true; },
  }));

  await assert.rejects(
    () => fixture.service.recordConfirmedRefund("refund-1"),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(insertCalled, false);
});

test("missing original sale ledger prevents refund share calculation", async () => {
  let insertCalled = false;
  const fixture = serviceWithQuery(confirmedRefundHandler({
    sale: null,
    onInsert: () => { insertCalled = true; },
  }));

  await assert.rejects(
    () => fixture.service.recordConfirmedRefund("refund-1"),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(insertCalled, false);
});

test("cumulative refund apportionment removes rounding drift across multiple partial refunds", async () => {
  let ledgerValues: unknown[] | undefined;
  const fixture = serviceWithQuery(confirmedRefundHandler({
    refund: { amount_minor: "52" },
    order: {
      amount_minor: "103",
      commission_base_amount_minor: "101",
    },
    payment: { amount_minor: "103" },
    refundedTotal: "103",
    priorRefundedTotal: "51",
    onInsert: (values) => { ledgerValues = values; },
  }));

  await fixture.service.recordConfirmedRefund("refund-1");

  // Previous refund total is 51: floor(101 * 51 / 103) = 50.
  // Full cumulative refund reverses 101, so this final event reverses 51.
  assert.equal(ledgerValues?.[5], "-51");
  assert.equal(ledgerValues?.[8], "-25");
  assert.equal(ledgerValues?.[9], "-26");
  assert.equal(ledgerValues?.[11], "-2");
  assert.equal(ledgerValues?.[12], "-23");
});


test("partial refund apportionment is deterministic even when workers process refunds out of order", async () => {
  let earlierRefundLedger: unknown[] | undefined;
  let laterRefundLedger: unknown[] | undefined;

  const laterRefund = serviceWithQuery(confirmedRefundHandler({
    refund: { id: "refund-later", amount_minor: "52", confirmed_at: "2026-12-06T12:00:00.000Z" },
    order: { amount_minor: "103", commission_base_amount_minor: "101" },
    payment: { amount_minor: "103" },
    refundedTotal: "103",
    priorRefundedTotal: "51",
    onInsert: (values) => { laterRefundLedger = values; },
  }));
  const earlierRefund = serviceWithQuery(confirmedRefundHandler({
    refund: { id: "refund-earlier", amount_minor: "51", confirmed_at: "2026-12-06T11:00:00.000Z" },
    order: { amount_minor: "103", commission_base_amount_minor: "101" },
    payment: { amount_minor: "103" },
    refundedTotal: "103",
    priorRefundedTotal: "0",
    onInsert: (values) => { earlierRefundLedger = values; },
  }));

  await laterRefund.service.recordConfirmedRefund("refund-later");
  await earlierRefund.service.recordConfirmedRefund("refund-earlier");

  assert.equal(earlierRefundLedger?.[5], "-50");
  assert.equal(laterRefundLedger?.[5], "-51");
  assert.equal(
    BigInt(String(earlierRefundLedger?.[5])) + BigInt(String(laterRefundLedger?.[5])),
    -101n,
  );
});
