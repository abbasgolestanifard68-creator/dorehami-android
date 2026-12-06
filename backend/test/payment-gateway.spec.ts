import { test } from "node:test";
import assert from "node:assert/strict";
import { SandboxPaymentGateway } from "../src/modules/finance/payment-gateway";

const secret = "ci-sandbox-webhook-secret-with-at-least-32-characters";

function eventBody(overrides: Record<string, unknown> = {}) {
  return Buffer.from(JSON.stringify({
    id: "evt_map_payment_001",
    type: "payment.succeeded",
    data: {
      providerTransactionId: "sbx_123e4567-e89b-42d3-a456-426614174000",
      orderNumber: "DOR-123e4567-e89b-42d3-a456-426614174001",
      amountMinor: "1250000",
      currencyCode: "IRR",
      providerReference: "sandbox-ref-001",
    },
    ...overrides,
  }));
}

test("sandbox gateway creates a clearly non-real checkout reference", async () => {
  const gateway = new SandboxPaymentGateway(secret);
  const checkout = await gateway.createCheckout({
    paymentTransactionId: "123e4567-e89b-42d3-a456-426614174000",
    orderNumber: "DOR-123e4567-e89b-42d3-a456-426614174001",
    amountMinor: "1250000",
    currencyCode: "IRR",
  });

  assert.equal(checkout.providerTransactionId, "sbx_123e4567-e89b-42d3-a456-426614174000");
  assert.ok(checkout.checkoutUrl.startsWith("sandbox://checkout/"));
  assert.ok(checkout.expiresAt.getTime() > Date.now());
});

test("sandbox webhook verifies HMAC against the exact raw request bytes", () => {
  const gateway = new SandboxPaymentGateway(secret);
  const body = eventBody();
  const signature = SandboxPaymentGateway.signWebhook(body, secret);

  assert.equal(gateway.verifyWebhookSignature(body, signature), true);
  assert.equal(gateway.verifyWebhookSignature(Buffer.from(body.toString() + " "), signature), false);
  assert.equal(gateway.verifyWebhookSignature(body, "not-a-signature"), false);
});

test("sandbox webhook parser returns a strict typed success event", () => {
  const gateway = new SandboxPaymentGateway(secret);
  const parsed = gateway.parseWebhook(eventBody());

  assert.deepEqual(parsed, {
    eventId: "evt_map_payment_001",
    eventType: "payment.succeeded",
    providerTransactionId: "sbx_123e4567-e89b-42d3-a456-426614174000",
    orderNumber: "DOR-123e4567-e89b-42d3-a456-426614174001",
    amountMinor: "1250000",
    currencyCode: "IRR",
    providerReference: "sandbox-ref-001",
  });
});

test("sandbox webhook parser rejects unsafe numeric amounts", () => {
  const gateway = new SandboxPaymentGateway(secret);
  const raw = eventBody({
    data: {
      providerTransactionId: "sbx_123e4567-e89b-42d3-a456-426614174000",
      orderNumber: "DOR-123e4567-e89b-42d3-a456-426614174001",
      amountMinor: 1250000,
      currencyCode: "IRR",
    },
  });

  assert.throws(() => gateway.parseWebhook(raw), /INVALID_PAYMENT_AMOUNT/);
});

test("sandbox checkout is unavailable when its webhook secret is missing", async () => {
  const gateway = new SandboxPaymentGateway(undefined);
  await assert.rejects(
    () => gateway.createCheckout({
      paymentTransactionId: "123e4567-e89b-42d3-a456-426614174000",
      orderNumber: "DOR-123e4567-e89b-42d3-a456-426614174001",
      amountMinor: "100",
      currencyCode: "IRR",
    }),
    /SANDBOX_PAYMENT_SECRET_NOT_CONFIGURED/,
  );
});
