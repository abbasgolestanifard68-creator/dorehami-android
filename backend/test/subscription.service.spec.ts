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
      work({ query: handler }),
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

test("availability requires an administrator-enabled priced plan after the grace period", async () => {
  const database = fakeDatabase(async (sql) => {
    assert.match(sql, /subscription_plans plan/);
    assert.match(sql, /plan\.is_active = true AND plan\.price_irr IS NOT NULL/);
    return { rows: [availabilityRow(false)] };
  });
  const service = new SubscriptionService(database, {} as PaymentProviderRegistry);
  assert.deepEqual(
    await service.getAvailability("00000000-0000-4000-8000-000000000001"),
    { purchaseAvailable: false, hasActiveSubscription: false },
  );
});

test("threshold cannot be recorded at or below 200,000 qualified accounts", async () => {
  const database = fakeDatabase(async () => {
    throw new Error("database must not be queried");
  });
  const service = new SubscriptionService(database, {} as PaymentProviderRegistry);
  for (const count of [199_999, 200_000]) {
    await assert.rejects(
      () => service.recordThresholdReached(count, "eligibility-v1"),
      (error: unknown) => error instanceof BadRequestException,
    );
  }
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
  const result = await service.recordThresholdReached(200_001, "eligible-accounts-v1");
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
