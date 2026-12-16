export const PAYMENT_PROVIDERS = Symbol("PAYMENT_PROVIDERS");

export interface PaymentCheckoutRequest {
  orderId: string;
  amountIrr: number;
  currency: "IRR";
  description: string;
}

export interface PaymentCheckoutResult {
  providerOrderId: string;
  redirectUrl: string;
}

export interface VerifiedPaymentCallback {
  providerOrderId: string;
  transactionId: string;
  amountIrr: number;
  currency: "IRR";
  status: "paid" | "failed";
}

export interface PaymentProvider {
  readonly key: string;
  /** Provider implementations must make repeated calls with the same orderId idempotent. */
  createCheckout(request: PaymentCheckoutRequest): Promise<PaymentCheckoutResult>;
  /** Verify signature and perform a provider-side transaction lookup; never trust callback fields alone. */
  verifyCallback(payload: Record<string, unknown>, signature: string, rawBody: Buffer): Promise<VerifiedPaymentCallback>;
}
