import { test } from "node:test";
import assert from "node:assert/strict";
import { ConflictException } from "@nestjs/common";
import { SubscriptionService } from "../src/modules/subscriptions/subscription.service";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { PaymentProviderRegistry } from "../src/modules/payments/payment-provider.registry";

const orderId = "00000000-0000-4000-8000-000000000101";
const userId = "00000000-0000-4000-8000-000000000102";
const managerId = "00000000-0000-4000-8000-000000000103";
const creditId = "00000000-0000-4000-8000-000000000104";

function serviceWith(handler: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>) {
  const database = {
    transaction: async <T>(work: (client: unknown) => Promise<T>) => work({ query: handler }),
  } as unknown as DatabaseService;
  return new SubscriptionService(database, {} as PaymentProviderRegistry);
}

const input = {
  orderId,
  provider: "test-provider",
  providerRefundId: "refund-reference-001",
  amountIrr: 1500000,
  reason: "Provider dashboard confirms full refund",
};

test("verified full refund reverses commission once and revokes entitlement", async () => {
  const statements: string[] = [];
  const service = serviceWith(async (sql) => {
    statements.push(sql);
    if (sql.includes("FROM subscription_orders")) return { rows: [{
      id: orderId, status: "paid", amount_irr_snapshot: "1500000",
      currency_snapshot: "IRR", payment_provider: "test-provider", user_id: userId,
    }] };
    if (sql.includes("FROM refund_records") && sql.includes("provider_refund_id")) return { rows: [] };
    if (sql.includes("FROM payment_transactions")) return { rows: [{ total_verified_irr: "1500000" }] };
    if (sql.includes("FROM refund_records") && sql.includes("order_id")) return { rows: [] };
    if (sql.includes("INSERT INTO refund_records")) return { rows: [{ id: "00000000-0000-4000-8000-000000000105" }] };
    if (sql.includes("FROM acquisition_commission_ledger")) return { rows: [{
      id: creditId, manager_user_id: managerId, net_amount_irr: "675000",
      available_at: new Date("2026-12-18T10:00:00.000Z"),
    }] };
    if (sql.includes("INSERT INTO acquisition_commission_ledger")) {
      assert.match(sql, /commission_reversal/);
      return { rows: [{ id: "00000000-0000-4000-8000-000000000106" }] };
    }
    return { rows: [] };
  });

  const result = await service.recordVerifiedFullRefund("00000000-0000-4000-8000-000000000107", input);
  assert.equal(result.status, "refunded");
  assert.equal(result.duplicate, false);
  assert.equal(result.commissionReversed, true);
  assert.ok(statements.some(sql => sql.includes("UPDATE subscription_orders SET status = 'refunded'")));
  assert.ok(statements.some(sql => sql.includes("UPDATE payment_transactions SET status = 'refunded'")));
  assert.ok(statements.some(sql => sql.includes("UPDATE user_entitlements")));
  assert.ok(statements.some(sql => sql.includes("subscription.refund.reconciled")));
});

test("partial refunds are rejected without writing refund or ledger records", async () => {
  let writes = 0;
  const service = serviceWith(async (sql) => {
    if (sql.includes("FROM subscription_orders")) return { rows: [{
      id: orderId, status: "paid", amount_irr_snapshot: "1500000",
      currency_snapshot: "IRR", payment_provider: "test-provider", user_id: userId,
    }] };
    if (sql.includes("FROM refund_records") && sql.includes("provider_refund_id")) return { rows: [] };
    if (sql.includes("FROM payment_transactions")) return { rows: [{ total_verified_irr: "1500000" }] };
    if (sql.includes("FROM refund_records") && sql.includes("order_id")) return { rows: [] };
    if (sql.includes("INSERT") || sql.includes("UPDATE")) writes += 1;
    return { rows: [] };
  });

  await assert.rejects(
    () => service.recordVerifiedFullRefund("00000000-0000-4000-8000-000000000107", { ...input, amountIrr: 500000 }),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(writes, 0);
});

test("same verified provider refund reference is idempotent", async () => {
  const service = serviceWith(async (sql) => {
    if (sql.includes("FROM subscription_orders")) return { rows: [{
      id: orderId, status: "refunded", amount_irr_snapshot: "1500000",
      currency_snapshot: "IRR", payment_provider: "test-provider", user_id: userId,
    }] };
    if (sql.includes("FROM refund_records") && sql.includes("provider_refund_id")) return { rows: [{
      id: "00000000-0000-4000-8000-000000000105",
      order_id: orderId, amount_irr: "1500000", status: "verified",
    }] };
    throw new Error("No further query should be needed for an idempotent replay.");
  });

  const result = await service.recordVerifiedFullRefund("00000000-0000-4000-8000-000000000107", input);
  assert.equal(result.duplicate, true);
  assert.equal(result.status, "refunded");
});

test("concurrent refund uniqueness conflicts return stable conflict responses", async () => {
  for (const constraint of [
    "uq_refund_records_provider_reference",
    "uq_refund_records_one_active_per_order",
  ]) {
    const service = serviceWith(async (sql) => {
      if (sql.includes("FROM subscription_orders")) return { rows: [{
        id: orderId, status: "paid", amount_irr_snapshot: "1500000",
        currency_snapshot: "IRR", payment_provider: "test-provider", user_id: userId,
      }] };
      if (sql.includes("FROM refund_records") && sql.includes("provider_refund_id")) return { rows: [] };
      if (sql.includes("FROM payment_transactions")) return { rows: [{ total_verified_irr: "1500000" }] };
      if (sql.includes("FROM refund_records") && sql.includes("order_id")) return { rows: [] };
      if (sql.includes("INSERT INTO refund_records")) {
        throw Object.assign(new Error("duplicate key"), { code: "23505", constraint });
      }
      return { rows: [] };
    });

    await assert.rejects(
      () => service.recordVerifiedFullRefund("00000000-0000-4000-8000-000000000107", input),
      (error: unknown) => error instanceof ConflictException,
    );
  }
});

