import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ConflictException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { MapSubscriptionPaymentService } from "../src/modules/finance/map-subscription-payment.service";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { ConfigService } from "@nestjs/config";
import type { ReferralCommissionLedgerService } from "../src/modules/finance/referral-commission-ledger.service";
import type { PaymentGateway, SandboxPaymentEvent } from "../src/modules/finance/payment-gateway";

const secret = "ci-sandbox-webhook-secret-with-at-least-32-characters";
const rawBody = Buffer.from('{"test":"sandbox-event"}');
const event: SandboxPaymentEvent = {
  eventId: "evt_test_001",
  eventType: "payment.succeeded",
  providerTransactionId: "sbx_123e4567-e89b-42d3-a456-426614174000",
  orderNumber: "DOR-123e4567-e89b-42d3-a456-426614174001",
  amountMinor: "1250000",
  currencyCode: "IRR",
  providerReference: "sandbox-ref-001",
};

type QueryResult = { rows: any[]; rowCount: number };
type QueryHandler = (sql: string, values?: unknown[]) => Promise<QueryResult>;

function makeService(options: {
  mode?: string;
  environment?: string;
  query?: QueryHandler;
  event?: SandboxPaymentEvent;
  validSignature?: boolean;
  ledgerResult?: unknown;
} = {}) {
  const seen: Array<{ sql: string; values?: unknown[] }> = [];
  const handler: QueryHandler = options.query ?? (async (sql) => {
    throw new Error("Unexpected SQL in test: " + sql);
  });
  const database = {
    transaction: async (work: (client: { query: QueryHandler }) => Promise<unknown>) =>
      work({
        query: async (sql: string, values?: unknown[]) => {
          seen.push({ sql, values });
          return handler(sql, values);
        },
      }),
  } as unknown as DatabaseService;
  const config = {
    get: (key: string, fallback?: string) => {
      if (key === "NODE_ENV") return options.environment ?? "test";
      if (key === "PAYMENTS_MODE") return options.mode ?? "sandbox";
      return fallback;
    },
  } as unknown as ConfigService;
  let ledgerCalls = 0;
  const ledger = {
    recordConfirmedSale: async () => {
      ledgerCalls += 1;
      return options.ledgerResult ?? { recorded: true, ledgerEntryId: "sale-ledger-1" };
    },
  } as unknown as ReferralCommissionLedgerService;
  const gateway = {
    providerCode: "sandbox",
    createCheckout: async () => ({
      providerTransactionId: event.providerTransactionId,
      checkoutUrl: "sandbox://checkout/test",
      expiresAt: new Date("2026-12-06T12:15:00.000Z"),
    }),
    verifyWebhookSignature: () => options.validSignature ?? true,
    parseWebhook: () => options.event ?? event,
  } as unknown as PaymentGateway;

  return {
    service: new MapSubscriptionPaymentService(database, config, ledger, gateway),
    seen,
    ledgerCalls: () => ledgerCalls,
  };
}

test("payments stay disabled unless sandbox is explicitly enabled", async () => {
  const fixture = makeService({ mode: "disabled" });

  await assert.rejects(
    () => fixture.service.createMapSubscriptionCheckout(
      "11111111-1111-4111-8111-111111111111",
      { durationMonths: 3 },
      "map-checkout-key-001",
    ),
    (error: unknown) => error instanceof ServiceUnavailableException,
  );
  assert.equal(fixture.seen.length, 0);
});

test("production can never activate the sandbox checkout or webhook processor", async () => {
  const fixture = makeService({ mode: "sandbox", environment: "production" });

  await assert.rejects(
    () => fixture.service.processSandboxWebhook(rawBody, "valid"),
    (error: unknown) => error instanceof ServiceUnavailableException,
  );
  assert.equal(fixture.seen.length, 0);
});

test("invalid webhook signatures are rejected before any database write", async () => {
  const fixture = makeService({ validSignature: false });

  await assert.rejects(
    () => fixture.service.processSandboxWebhook(rawBody, "invalid"),
    (error: unknown) => error instanceof UnauthorizedException,
  );
  assert.equal(fixture.seen.length, 0);
});

test("confirmed sandbox payment processes receipt, commission and entitlement in an idempotent sequence", async () => {
  const fixture = makeService({
    query: async (sql) => {
      if (sql.includes("INSERT INTO payment_webhook_receipts")) {
        return { rows: [{ id: "receipt-1" }], rowCount: 1 };
      }
      if (sql.includes("SELECT order_id") && sql.includes("FROM payment_transactions")) {
        return { rows: [{ order_id: "order-1" }], rowCount: 1 };
      }
      if (sql.includes("FROM subscription_orders") && sql.includes("FOR UPDATE") &&
          sql.includes("order_number")) {
        return {
          rows: [{
            id: "order-1",
            order_number: event.orderNumber,
            status: "pending",
            amount_minor: event.amountMinor,
            currency_code: event.currencyCode,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM payment_transactions") && sql.includes("FOR UPDATE")) {
        return {
          rows: [{
            id: "payment-1",
            amount_minor: event.amountMinor,
            currency_code: event.currencyCode,
            status: "pending",
            verified_at: null,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM subscription_orders") && sql.includes("product_code")) {
        return {
          rows: [{
            user_id: "user-1",
            product_code: "map_subscription",
            duration_months: 3,
            status: "paid",
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) {
        return { rows: [{ id: "user-1" }], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO user_map_subscriptions")) {
        return {
          rows: [{
            id: "entitlement-1",
            starts_at: new Date("2026-12-06T12:00:00.000Z"),
            expires_at: new Date("2027-03-06T12:00:00.000Z"),
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM user_map_subscriptions")) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes("INSERT INTO audit_logs")) return { rows: [], rowCount: 1 };
      if (sql.includes("UPDATE payment_transactions") ||
          sql.includes("UPDATE subscription_orders") ||
          sql.includes("UPDATE payment_webhook_receipts")) {
        return { rows: [], rowCount: 1 };
      }
      throw new Error("Unexpected SQL in success test: " + sql);
    },
  });

  const result = await fixture.service.processSandboxWebhook(rawBody, "valid");

  assert.deepEqual(result, { status: "processed", eventId: event.eventId });
  assert.equal(fixture.ledgerCalls(), 1);
  assert.ok(fixture.seen.some(x => x.sql.includes("UPDATE payment_transactions") && x.sql.includes("status = 'confirmed'")));
  assert.ok(fixture.seen.some(x => x.sql.includes("UPDATE subscription_orders") && x.sql.includes("status = 'paid'")));
  assert.ok(fixture.seen.some(x => x.sql.includes("INSERT INTO user_map_subscriptions")));
  assert.ok(fixture.seen.some(x => x.sql.includes("processing_status = 'processed'")));
});

test("a previously processed provider event is ignored without repeating finance writes", async () => {
  const payloadHash = (await import("node:crypto"))
    .createHash("sha256")
    .update(rawBody)
    .digest("hex");
  const fixture = makeService({
    query: async (sql) => {
      if (sql.includes("INSERT INTO payment_webhook_receipts")) return { rows: [], rowCount: 0 };
      if (sql.includes("FROM payment_webhook_receipts") && sql.includes("FOR UPDATE")) {
        return {
          rows: [{
            id: "receipt-existing",
            payload_hash: payloadHash,
            processing_status: "processed",
          }],
          rowCount: 1,
        };
      }
      throw new Error("No payment/order writes should run for a processed duplicate");
    },
  });

  assert.deepEqual(
    await fixture.service.processSandboxWebhook(rawBody, "valid"),
    { status: "duplicate_ignored", eventId: event.eventId },
  );
  assert.equal(fixture.ledgerCalls(), 0);
  assert.equal(fixture.seen.length, 2);
});

test("reusing a webhook event ID with a different body is rejected", async () => {
  const fixture = makeService({
    query: async (sql) => {
      if (sql.includes("INSERT INTO payment_webhook_receipts")) return { rows: [], rowCount: 0 };
      if (sql.includes("FROM payment_webhook_receipts") && sql.includes("FOR UPDATE")) {
        return {
          rows: [{
            id: "receipt-existing",
            payload_hash: "0".repeat(64),
            processing_status: "processed",
          }],
          rowCount: 1,
        };
      }
      throw new Error("Unexpected SQL");
    },
  });

  await assert.rejects(
    () => fixture.service.processSandboxWebhook(rawBody, "valid"),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(fixture.ledgerCalls(), 0);
});

test("missing eligible account on checkout is denied", async () => {
  const fixture = makeService({
    query: async () => ({ rows: [], rowCount: 0 }),
  });

  // The first query is the idempotency lookup, followed by the user eligibility lookup.
  // Both return no row in this fixture.
  await assert.rejects(
    () => fixture.service.createMapSubscriptionCheckout(
      "11111111-1111-4111-8111-111111111111",
      { durationMonths: 3 },
      "map-checkout-key-002",
    ),
    (error: unknown) => error instanceof UnauthorizedException,
  );
});


test("checkout retries with the same key return the existing pending checkout", async () => {
  const fixture = makeService({
    query: async (sql) => {
      if (sql.includes("FROM payment_transactions pt")) {
        return {
          rows: [{
            userId: "user-1",
            paymentTransactionId: "payment-1",
            orderNumber: "DOR-123e4567-e89b-42d3-a456-426614174001",
            status: "pending",
            checkoutUrl: "sandbox://checkout/existing",
            checkoutExpiresAt: "2026-12-06T12:15:00.000Z",
          }],
          rowCount: 1,
        };
      }
      throw new Error("No new order or payment should be inserted");
    },
  });

  const result = await fixture.service.createMapSubscriptionCheckout(
    "user-1",
    { durationMonths: 3 },
    "map-checkout-key-003",
  );
  assert.deepEqual(result, {
    status: "pending",
    orderNumber: "DOR-123e4567-e89b-42d3-a456-426614174001",
    paymentTransactionId: "payment-1",
    checkoutUrl: "sandbox://checkout/existing",
    checkoutExpiresAt: "2026-12-06T12:15:00.000Z",
    sandbox: true,
  });
  assert.equal(fixture.seen.length, 1);
});

test("an idempotency key used by another account cannot reveal or reuse that checkout", async () => {
  const fixture = makeService({
    query: async (sql) => {
      if (sql.includes("FROM payment_transactions pt")) {
        return {
          rows: [{
            userId: "another-user",
            paymentTransactionId: "payment-private",
            orderNumber: "DOR-123e4567-e89b-42d3-a456-426614174001",
            status: "pending",
            checkoutUrl: "sandbox://checkout/private",
            checkoutExpiresAt: "2026-12-06T12:15:00.000Z",
          }],
          rowCount: 1,
        };
      }
      throw new Error("No additional query should run");
    },
  });

  await assert.rejects(
    () => fixture.service.createMapSubscriptionCheckout(
      "user-1",
      { durationMonths: 3 },
      "map-checkout-key-004",
    ),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(fixture.seen.length, 1);
});


test("checkout snapshots explicit server plan price, VAT and approved commission base", async () => {
  let orderInsertValues: unknown[] | undefined;
  let paymentInsertValues: unknown[] | undefined;
  const fixture = makeService({
    query: async (sql, values) => {
      if (sql.includes("FROM payment_transactions pt")) return { rows: [], rowCount: 0 };
      if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) {
        return { rows: [{ id: "user-1" }], rowCount: 1 };
      }
      if (sql.includes("FROM user_acquisition_attribution")) return { rows: [], rowCount: 0 };
      if (sql.includes("FROM map_subscription_plans")) {
        return {
          rows: [{
            id: "plan-3m-v2",
            product_code: "map_subscription",
            duration_months: 3,
            version: 2,
            amount_minor: "1250000",
            vat_amount_minor: "100000",
            commission_base_amount_minor: "1080000",
            currency_code: "IRR",
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("INSERT INTO subscription_orders")) {
        orderInsertValues = values;
        return { rows: [{ id: "order-1" }], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO payment_transactions")) {
        paymentInsertValues = values;
        return { rows: [{ id: "payment-1" }], rowCount: 1 };
      }
      if (sql.includes("UPDATE payment_transactions")) return { rows: [], rowCount: 1 };
      throw new Error("Unexpected SQL in checkout test: " + sql);
    },
  });

  const result = await fixture.service.createMapSubscriptionCheckout(
    "user-1",
    { durationMonths: 3 },
    "map-checkout-key-005",
  );

  assert.equal(result.status, "pending");
  assert.equal(result.sandbox, true);
  assert.equal(orderInsertValues?.[4], "1250000");
  assert.equal(orderInsertValues?.[5], "100000");
  assert.equal(orderInsertValues?.[6], "1080000");
  assert.equal(orderInsertValues?.[10], "plan-3m-v2");
  assert.equal(orderInsertValues?.[11], 2);
  assert.equal(paymentInsertValues?.[1], "1250000");
  assert.equal(paymentInsertValues?.[3], "map-checkout-key-005");
});

test("a failed sandbox payment does not create a commission or map entitlement", async () => {
  const failedEvent: SandboxPaymentEvent = {
    ...event,
    eventId: "evt_failed_001",
    eventType: "payment.failed",
  };
  const fixture = makeService({
    event: failedEvent,
    query: async (sql) => {
      if (sql.includes("INSERT INTO payment_webhook_receipts")) {
        return { rows: [{ id: "receipt-failed-1" }], rowCount: 1 };
      }
      if (sql.includes("SELECT order_id") && sql.includes("FROM payment_transactions")) {
        return { rows: [{ order_id: "order-1" }], rowCount: 1 };
      }
      if (sql.includes("SELECT id, status, order_number FROM subscription_orders")) {
        return {
          rows: [{ id: "order-1", status: "pending", order_number: failedEvent.orderNumber }],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM payment_transactions") && sql.includes("FOR UPDATE")) {
        return {
          rows: [{
            id: "payment-1",
            status: "pending",
            amount_minor: failedEvent.amountMinor,
            currency_code: failedEvent.currencyCode,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("UPDATE payment_transactions") ||
          sql.includes("UPDATE subscription_orders") ||
          sql.includes("UPDATE payment_webhook_receipts")) {
        return { rows: [], rowCount: 1 };
      }
      throw new Error("Unexpected SQL in failed payment test: " + sql);
    },
  });

  const result = await fixture.service.processSandboxWebhook(rawBody, "valid");

  assert.deepEqual(result, { status: "processed", eventId: failedEvent.eventId });
  assert.equal(fixture.ledgerCalls(), 0);
  assert.ok(fixture.seen.some(x => x.sql.includes("status = 'failed'")));
  assert.equal(fixture.seen.some(x => x.sql.includes("INSERT INTO user_map_subscriptions")), false);
});

test("payment amount mismatch fails the webhook and prevents commission or entitlement", async () => {
  const mismatchedEvent: SandboxPaymentEvent = {
    ...event,
    eventId: "evt_amount_mismatch_001",
    amountMinor: "1250001",
  };
  const fixture = makeService({
    event: mismatchedEvent,
    query: async (sql) => {
      if (sql.includes("INSERT INTO payment_webhook_receipts")) {
        return { rows: [{ id: "receipt-mismatch-1" }], rowCount: 1 };
      }
      if (sql.includes("SELECT order_id") && sql.includes("FROM payment_transactions")) {
        return { rows: [{ order_id: "order-1" }], rowCount: 1 };
      }
      if (sql.includes("FROM subscription_orders") && sql.includes("order_number")) {
        return {
          rows: [{
            id: "order-1",
            order_number: mismatchedEvent.orderNumber,
            status: "pending",
            amount_minor: "1250000",
            currency_code: "IRR",
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM payment_transactions") && sql.includes("FOR UPDATE")) {
        return {
          rows: [{
            id: "payment-1",
            amount_minor: "1250000",
            currency_code: "IRR",
            status: "pending",
            verified_at: null,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("UPDATE payment_webhook_receipts")) return { rows: [], rowCount: 1 };
      throw new Error("No financial writes should be reached for a mismatched amount");
    },
  });

  await assert.rejects(
    () => fixture.service.processSandboxWebhook(rawBody, "valid"),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(fixture.ledgerCalls(), 0);
  assert.equal(fixture.seen.some(x => x.sql.includes("INSERT INTO user_map_subscriptions")), false);
  assert.ok(fixture.seen.some(x => x.sql.includes("processing_status = 'failed'")));
});


test("map access endpoint reads entitlement only for the authenticated account and server-active time window", async () => {
  const fixture = makeService({
    query: async (sql, values) => {
      assert.ok(sql.includes("user_id = $1::uuid"));
      assert.ok(sql.includes("starts_at <= clock.checked_at"));
      assert.ok(sql.includes("expires_at > clock.checked_at"));
      assert.deepEqual(values, ["authenticated-user-1"]);
      return {
        rows: [{
          checked_at: "2026-12-06T12:00:00.000Z",
          id: "entitlement-active-1",
          plan_code: "map_subscription",
          duration_months: 3,
          starts_at: "2026-12-01T00:00:00.000Z",
          expires_at: "2027-03-01T00:00:00.000Z",
        }],
        rowCount: 1,
      };
    },
  });

  const result = await fixture.service.getMyMapAccess("authenticated-user-1");

  assert.equal(result.hasMapAccess, true);
  assert.deepEqual(result.subscription, {
    id: "entitlement-active-1",
    planCode: "map_subscription",
    durationMonths: 3,
    startsAt: "2026-12-01T00:00:00.000Z",
    expiresAt: "2027-03-01T00:00:00.000Z",
  });
  assert.equal(result.checkedAt, "2026-12-06T12:00:00.000Z");
});

test("map access endpoint returns false when no server-active entitlement exists", async () => {
  const fixture = makeService({
    query: async (_sql, values) => {
      assert.deepEqual(values, ["authenticated-user-2"]);
      return { rows: [{ id: null, checked_at: "2026-12-06T12:00:00.000Z" }], rowCount: 1 };
    },
  });

  const result = await fixture.service.getMyMapAccess("authenticated-user-2");

  assert.deepEqual(result.subscription, null);
  assert.equal(result.hasMapAccess, false);
  assert.equal(result.checkedAt, "2026-12-06T12:00:00.000Z");
});


test("checkout preserves the user's canonical first-touch link even if another code is supplied later", async () => {
  let orderValues: unknown[] | undefined;
  const fixture = makeService({
    query: async (sql, values) => {
      if (sql.includes("FROM payment_transactions pt")) return { rows: [], rowCount: 0 };
      if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) return { rows: [{ id: "user-1" }], rowCount: 1 };
      if (sql.includes("FROM map_subscription_plans")) {
        return { rows: [{
          id: "plan-3m-v1", product_code: "map_subscription", duration_months: 3,
          version: 1, amount_minor: "1000000", vat_amount_minor: "0",
          commission_base_amount_minor: "1000000", currency_code: "IRR",
        }], rowCount: 1 };
      }
      if (sql.includes("FROM user_acquisition_attribution")) {
        return { rows: [{ attributionId: "first-attribution", acquisitionLinkId: "first-link" }], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO subscription_orders")) {
        orderValues = values;
        return { rows: [{ id: "order-first-touch" }], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO payment_transactions")) return { rows: [{ id: "payment-first-touch" }], rowCount: 1 };
      if (sql.includes("UPDATE payment_transactions")) return { rows: [], rowCount: 1 };
      throw new Error("Unexpected SQL in first-touch test: " + sql);
    },
  });
  const result = await fixture.service.createMapSubscriptionCheckout(
    "user-1",
    { durationMonths: 3, acquisitionLinkCode: "LINK_FROM_ANOTHER_MANAGER" } as any,
    "map-checkout-key-first-touch",
  );
  assert.equal(result.status, "pending");
  assert.equal(orderValues?.[8], "first-link");
  assert.equal(orderValues?.[9], "first-attribution");
  assert.equal(fixture.seen.some((entry) => entry.sql.includes("FROM acquisition_links")), false);
  assert.equal(fixture.seen.some((entry) => entry.sql.includes("INSERT INTO acquisition_attributions")), false);
});
