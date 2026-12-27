import { test } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { SubscriptionService } from "../src/modules/subscriptions/subscription.service";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { PaymentProviderRegistry } from "../src/modules/payments/payment-provider.registry";

function fakeDatabase(
  handler: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>,
): DatabaseService {
  return {
    transaction: async <T>(work: (client: unknown) => Promise<T>) =>
      work({ query: async (sql: string, values?: unknown[]) => {
        const result = await handler(sql, values);
        return { ...result, rowCount: result.rows.length };
      } }),
  } as unknown as DatabaseService;
}

function availabilityRow(purchaseAvailable: boolean) {
  return {
    threshold_reached_at: purchaseAvailable ? new Date("2026-01-01T00:00:00.000Z") : null,
    purchase_opens_at: purchaseAvailable ? new Date("2026-01-08T00:00:00.000Z") : null,
    purchase_available: purchaseAvailable,
    has_active_subscription: false,
  };
}

test("availability hides threshold count and schedule from client response", async () => {
  const database = fakeDatabase(async (sql) => {
    assert.match(sql, /map_access_policy/);
    return { rows: [availabilityRow(true)] };
  });
  const service = new SubscriptionService(database, {} as PaymentProviderRegistry);
  const response = await service.getAvailability("00000000-0000-4000-8000-000000000001");
  assert.deepEqual(response, { purchaseAvailable: true, hasActiveSubscription: false });
});

test("plans remain hidden before the immutable purchase opening time", async () => {
  let queries = 0;
  const database = fakeDatabase(async (sql) => {
    queries += 1;
    assert.match(sql, /map_access_policy/);
    return { rows: [availabilityRow(false)] };
  });
  const service = new SubscriptionService(database, {} as PaymentProviderRegistry);
  assert.deepEqual(await service.listPlans("00000000-0000-4000-8000-000000000001"), []);
  assert.equal(queries, 1, "plan catalog must not be queried before purchase opens");
});

test("threshold cannot be recorded below 200,000 eligible accounts", async () => {
  const database = fakeDatabase(async () => {
    throw new Error("database must not be queried");
  });
  const service = new SubscriptionService(database, {} as PaymentProviderRegistry);
  await assert.rejects(
    () => service.recordThresholdReached(199_999, "eligibility-v1"),
    (error: unknown) => error instanceof BadRequestException,
  );
});

test("threshold event is recorded once and audited", async () => {
  const statements: string[] = [];
  const timestamp = new Date("2026-12-16T00:00:00.000Z");
  const database = fakeDatabase(async (sql) => {
    statements.push(sql);
    if (sql.includes("INSERT INTO map_access_threshold_events")) {
      return { rows: [{ threshold_reached_at: timestamp }] };
    }
    return { rows: [] };
  });
  const service = new SubscriptionService(database, {} as PaymentProviderRegistry);
  const result = await service.recordThresholdReached(200_000, "eligible-accounts-v1");
  assert.deepEqual(result, { recorded: true, thresholdReachedAt: timestamp.toISOString() });
  assert.equal(statements.length, 2);
  assert.match(statements[1], /map\.access\.threshold\.reached/);
});

test("purchase is denied before provider lookup when the grace period is not over", async () => {
  let providerLookups = 0;
  const database = fakeDatabase(async () => ({ rows: [availabilityRow(false)] }));
  const providers = {
    getDefault: () => { providerLookups += 1; throw new ServiceUnavailableException(); },
  } as unknown as PaymentProviderRegistry;
  const service = new SubscriptionService(database, providers);
  await assert.rejects(
    () => service.createOrder("00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", "A".repeat(43)),
    (error: unknown) => error instanceof ForbiddenException,
  );
  assert.equal(providerLookups, 0);
});

test("order creation fails closed before inserting an order when no provider is configured", async () => {
  let writes = 0;
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("map_access_policy")) return { rows: [availabilityRow(true)] };
    writes += 1;
    return { rows: [] };
  });
  const providers = {
    getDefault: () => { throw new ServiceUnavailableException({ code: "PAYMENT_PROVIDER_NOT_CONFIGURED" }); },
  } as unknown as PaymentProviderRegistry;
  const service = new SubscriptionService(database, providers);
  await assert.rejects(
    () => service.createOrder("00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", "A".repeat(43)),
    (error: unknown) => error instanceof ServiceUnavailableException,
  );
  assert.equal(writes, 0);
});

test("order creation rejects weak or malformed idempotency keys", async () => {
  const database = fakeDatabase(async () => {
    throw new Error("database must not be queried");
  });
  const providers = { getDefault: () => { throw new Error("provider must not be queried"); } } as unknown as PaymentProviderRegistry;
  const service = new SubscriptionService(database, providers);
  await assert.rejects(
    () => service.createOrder("00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", "weak-key"),
    (error: unknown) => error instanceof BadRequestException,
  );
});


test("verified payments serialize on the account row before locking the order and extending entitlement", async () => {
  const statements: string[] = [];
  const startsAt = new Date("2026-12-28T00:00:00.000Z");
  const database = fakeDatabase(async (sql) => {
    statements.push(sql);
    if (sql.includes("SELECT user_id FROM subscription_orders")) return { rows: [{ user_id: "user-1" }] };
    if (sql.includes("SELECT id FROM users WHERE id = $1 FOR UPDATE")) return { rows: [{ id: "user-1" }] };
    if (sql.includes("SELECT id, user_id, status, amount_irr_snapshot")) {
      return { rows: [{
        id: "order-1",
        user_id: "user-1",
        status: "pending",
        amount_irr_snapshot: "150000",
        currency_snapshot: "IRR",
        duration_months_snapshot: 3,
        referral_manager_user_id: null,
      }] };
    }
    if (sql.includes("SELECT GREATEST(")) return { rows: [{ starts_at: startsAt }] };
    if (sql.includes("INSERT INTO user_entitlements")) return { rows: [{ id: "entitlement-1" }] };
    if (sql.includes("INSERT INTO payment_transactions")) return { rows: [{ id: "transaction-1" }] };
    return { rows: [] };
  });
  const service = new SubscriptionService(database, {} as PaymentProviderRegistry);
  const result = await (service as any).applyVerifiedPayment("provider", {
    providerOrderId: "provider-order-1",
    transactionId: "provider-transaction-1",
    amountIrr: 150000,
    currency: "IRR",
    status: "paid",
  });
  assert.equal(result.status, "paid");
  const ownerLookup = statements.findIndex((sql) => sql.includes("SELECT user_id FROM subscription_orders"));
  const userLock = statements.findIndex((sql) => sql.includes("SELECT id FROM users WHERE id = $1 FOR UPDATE"));
  const orderLock = statements.findIndex((sql) => sql.includes("SELECT id, user_id, status, amount_irr_snapshot"));
  const entitlementRead = statements.findIndex((sql) => sql.includes("SELECT GREATEST("));
  assert.ok(ownerLookup >= 0 && ownerLookup < userLock);
  assert.ok(userLock < orderLock);
  assert.ok(orderLock < entitlementRead);
});


test("a distinct verified transaction for an already-paid order is recorded as an anomaly without a second entitlement", async () => {
  const statements: string[] = [];
  const database = fakeDatabase(async (sql) => {
    statements.push(sql);
    if (sql.includes("SELECT user_id FROM subscription_orders")) return { rows: [{ user_id: "user-1" }] };
    if (sql.includes("SELECT id FROM users WHERE id = $1 FOR UPDATE")) return { rows: [{ id: "user-1" }] };
    if (sql.includes("SELECT id, user_id, status, amount_irr_snapshot")) {
      return { rows: [{
        id: "order-1", user_id: "user-1", status: "paid",
        amount_irr_snapshot: "150000", currency_snapshot: "IRR",
        duration_months_snapshot: 3, referral_manager_user_id: "manager-1",
      }] };
    }
    if (sql.includes("SELECT order_id, status, amount_irr, currency FROM payment_transactions")) return { rows: [] };
    if (sql.includes("INSERT INTO payment_transactions")) return { rows: [{ id: "second-transaction" }] };
    return { rows: [] };
  });
  const service = new SubscriptionService(database, {} as PaymentProviderRegistry);
  const result = await (service as any).applyVerifiedPayment("provider", {
    providerOrderId: "provider-order-1",
    transactionId: "provider-transaction-2",
    amountIrr: 150000,
    currency: "IRR",
    status: "paid",
  });
  assert.deepEqual(result, { status: "paid", duplicate: true, anomaly: "unexpected_second_charge" });
  assert.equal(statements.some((sql) => sql.includes("subscription.payment.unexpected_second_charge")), true);
  assert.equal(statements.some((sql) => sql.includes("INSERT INTO user_entitlements")), false);
  assert.equal(statements.some((sql) => sql.includes("acquisition_commission_ledger")), false);
});

test("the same verified transaction for an already-paid order remains an ordinary idempotent duplicate", async () => {
  const statements: string[] = [];
  const database = fakeDatabase(async (sql) => {
    statements.push(sql);
    if (sql.includes("SELECT user_id FROM subscription_orders")) return { rows: [{ user_id: "user-1" }] };
    if (sql.includes("SELECT id FROM users WHERE id = $1 FOR UPDATE")) return { rows: [{ id: "user-1" }] };
    if (sql.includes("SELECT id, user_id, status, amount_irr_snapshot")) {
      return { rows: [{
        id: "order-1", user_id: "user-1", status: "paid",
        amount_irr_snapshot: "150000", currency_snapshot: "IRR",
        duration_months_snapshot: 3, referral_manager_user_id: null,
      }] };
    }
    if (sql.includes("SELECT order_id, status, amount_irr, currency FROM payment_transactions")) {
      return { rows: [{ order_id: "order-1", status: "verified", amount_irr: "150000", currency: "IRR" }] };
    }
    return { rows: [] };
  });
  const service = new SubscriptionService(database, {} as PaymentProviderRegistry);
  const result = await (service as any).applyVerifiedPayment("provider", {
    providerOrderId: "provider-order-1",
    transactionId: "provider-transaction-1",
    amountIrr: 150000,
    currency: "IRR",
    status: "paid",
  });
  assert.deepEqual(result, { status: "paid", duplicate: true });
  assert.equal(statements.some((sql) => sql.includes("INSERT INTO payment_transactions")), false);
  assert.equal(statements.some((sql) => sql.includes("subscription.payment.unexpected_second_charge")), false);
});
