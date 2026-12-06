import { createHmac, randomUUID } from "node:crypto";

const CONFIRMATION = "SEND_NON_REAL_SANDBOX_EVENT";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(name + " is required.");
  return value;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || host === "127.0.0.1") return true;
  if (host.startsWith("10.") || host.startsWith("192.168.")) return true;
  if (host.startsWith("172.")) {
    const second = Number(host.split(".")[1]);
    return Number.isInteger(second) && second >= 16 && second <= 31;
  }
  return false;
}

function mainEvent() {
  const paymentTransactionId = required("SANDBOX_PAYMENT_TRANSACTION_ID");
  const orderNumber = required("SANDBOX_ORDER_NUMBER");
  const amountMinor = required("SANDBOX_AMOUNT_MINOR");
  const currencyCode = process.env.SANDBOX_CURRENCY_CODE?.trim() || "IRR";
  const eventType = process.env.SANDBOX_EVENT_TYPE?.trim() || "payment.succeeded";

  if (!/^[0-9a-f-]{36}$/i.test(paymentTransactionId)) {
    throw new Error("SANDBOX_PAYMENT_TRANSACTION_ID must be a UUID.");
  }
  if (!/^DOR-[0-9a-f-]{36}$/i.test(orderNumber)) {
    throw new Error("SANDBOX_ORDER_NUMBER must be a DOR order number.");
  }
  if (!/^[1-9][0-9]{0,17}$/.test(amountMinor)) {
    throw new Error("SANDBOX_AMOUNT_MINOR must be a positive integer string in the configured currency unit.");
  }
  if (!/^[A-Z]{3}$/.test(currencyCode)) {
    throw new Error("SANDBOX_CURRENCY_CODE must be a three-letter uppercase currency code.");
  }
  if (eventType !== "payment.succeeded" && eventType !== "payment.failed") {
    throw new Error("SANDBOX_EVENT_TYPE must be payment.succeeded or payment.failed.");
  }

  return {
    id: "evt_" + randomUUID(),
    type: eventType,
    data: {
      providerTransactionId: "sbx_" + paymentTransactionId,
      orderNumber,
      amountMinor,
      currencyCode,
      providerReference: "sandbox-ref-" + randomUUID(),
    },
  };
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Sandbox event simulation is forbidden in Production.");
  }
  if (process.env.PAYMENTS_MODE !== "sandbox") {
    throw new Error("Set PAYMENTS_MODE=sandbox in a non-production environment first.");
  }
  if (process.env.SANDBOX_SIMULATOR_CONFIRMATION !== CONFIRMATION) {
    throw new Error("Set SANDBOX_SIMULATOR_CONFIRMATION=" + CONFIRMATION + " to explicitly authorize a non-real event.");
  }

  const secret = required("PAYMENT_SANDBOX_WEBHOOK_SECRET");
  if (secret.length < 32) throw new Error("PAYMENT_SANDBOX_WEBHOOK_SECRET must contain at least 32 characters.");

  const baseUrl = new URL(required("SANDBOX_PAYMENT_BASE_URL"));
  if (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") {
    throw new Error("SANDBOX_PAYMENT_BASE_URL must use HTTP or HTTPS.");
  }
  if (!isPrivateOrLoopbackHost(baseUrl.hostname)) {
    throw new Error("The sandbox simulator may target only localhost or a private network host.");
  }

  const event = mainEvent();
  const rawBody = Buffer.from(JSON.stringify(event), "utf8");
  const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
  const endpoint = new URL("/v1/payments/webhooks/sandbox", baseUrl).toString();

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Payment-Signature": signature,
    },
    body: rawBody,
  });
  const responseBody = await response.text();

  process.stdout.write("Sandbox event: " + event.type + "\n");
  process.stdout.write("Event ID: " + event.id + "\n");
  process.stdout.write("HTTP status: " + response.status + "\n");
  process.stdout.write(responseBody + "\n");

  if (!response.ok) {
    throw new Error("Sandbox webhook returned HTTP " + response.status + ".");
  }
}

main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : "Sandbox simulation failed") + "\n");
  process.exitCode = 1;
});
