import { createHmac, timingSafeEqual } from "node:crypto";

export type SandboxCheckoutRequest = {
  paymentTransactionId: string;
  orderNumber: string;
  amountMinor: string;
  currencyCode: string;
};

export type SandboxCheckoutResult = {
  providerTransactionId: string;
  checkoutUrl: string;
  expiresAt: Date;
};

export type SandboxPaymentEvent = {
  eventId: string;
  eventType: "payment.succeeded" | "payment.failed";
  providerTransactionId: string;
  orderNumber: string;
  amountMinor: string;
  currencyCode: string;
  providerReference: string | null;
};

export interface PaymentGateway {
  readonly providerCode: "sandbox";
  createCheckout(input: SandboxCheckoutRequest): Promise<SandboxCheckoutResult>;
  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean;
  parseWebhook(rawBody: Buffer): SandboxPaymentEvent;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class SandboxPaymentGateway implements PaymentGateway {
  readonly providerCode = "sandbox" as const;

  constructor(private readonly webhookSecret: string | undefined) {}

  async createCheckout(input: SandboxCheckoutRequest): Promise<SandboxCheckoutResult> {
    if (!this.webhookSecret || this.webhookSecret.length < 32) {
      throw new Error("SANDBOX_PAYMENT_SECRET_NOT_CONFIGURED");
    }
    const token = createHmac("sha256", this.webhookSecret)
      .update(input.paymentTransactionId + ":" + input.orderNumber)
      .digest("hex")
      .slice(0, 32);

    return {
      providerTransactionId: "sbx_" + input.paymentTransactionId,
      checkoutUrl: "sandbox://checkout/" + token,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
    if (!this.webhookSecret || !Buffer.isBuffer(rawBody) || !signature) return false;
    const supplied = signature.trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(supplied)) return false;
    const expected = createHmac("sha256", this.webhookSecret).update(rawBody).digest();
    const actual = Buffer.from(supplied, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  parseWebhook(rawBody: Buffer): SandboxPaymentEvent {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody.toString("utf8"));
    } catch {
      throw new Error("INVALID_PAYMENT_WEBHOOK_JSON");
    }

    if (!isRecord(parsed) || !isRecord(parsed.data)) {
      throw new Error("INVALID_PAYMENT_WEBHOOK_SHAPE");
    }
    const data = parsed.data;
    const eventId = parsed.id;
    const eventType = parsed.type;
    const providerTransactionId = data.providerTransactionId;
    const orderNumber = data.orderNumber;
    const amountMinor = data.amountMinor;
    const currencyCode = data.currencyCode;
    const providerReference = data.providerReference;

    if (typeof eventId !== "string" || !/^[A-Za-z0-9_-]{1,180}$/.test(eventId)) {
      throw new Error("INVALID_PAYMENT_EVENT_ID");
    }
    if (eventType !== "payment.succeeded" && eventType !== "payment.failed") {
      throw new Error("UNSUPPORTED_PAYMENT_EVENT_TYPE");
    }
    if (typeof providerTransactionId !== "string" || !/^sbx_[0-9a-f-]{36}$/i.test(providerTransactionId)) {
      throw new Error("INVALID_PROVIDER_TRANSACTION_ID");
    }
    if (typeof orderNumber !== "string" || !/^DOR-[0-9a-f-]{36}$/i.test(orderNumber)) {
      throw new Error("INVALID_PAYMENT_ORDER_REFERENCE");
    }
    if (typeof amountMinor !== "string" || !/^[1-9][0-9]{0,17}$/.test(amountMinor)) {
      throw new Error("INVALID_PAYMENT_AMOUNT");
    }
    if (typeof currencyCode !== "string" || !/^[A-Z]{3}$/.test(currencyCode)) {
      throw new Error("INVALID_PAYMENT_CURRENCY");
    }
    if (providerReference !== undefined && providerReference !== null &&
        (typeof providerReference !== "string" || providerReference.length > 160)) {
      throw new Error("INVALID_PROVIDER_REFERENCE");
    }

    return {
      eventId,
      eventType,
      providerTransactionId,
      orderNumber,
      amountMinor,
      currencyCode,
      providerReference: typeof providerReference === "string" ? providerReference : null,
    };
  }

  static signWebhook(rawBody: Buffer, secret: string): string {
    return createHmac("sha256", secret).update(rawBody).digest("hex");
  }
}

export const PAYMENT_GATEWAY = Symbol("PAYMENT_GATEWAY");
