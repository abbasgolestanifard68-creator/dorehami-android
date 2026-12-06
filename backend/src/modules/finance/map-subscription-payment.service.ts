import {
  BadRequestException,
  Inject,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseService } from "../database/database.service";
import { ReferralCommissionLedgerService } from "./referral-commission-ledger.service";
import type { MapSubscriptionCheckoutDto } from "./dto/map-subscription-checkout.dto";
import { PAYMENT_GATEWAY, type PaymentGateway, type SandboxPaymentEvent } from "./payment-gateway";

type CreatedCheckout = {
  paymentTransactionId: string;
  orderId: string;
  orderNumber: string;
  amountMinor: string;
  currencyCode: string;
};

type ExistingCheckout = {
  userId: string;
  paymentTransactionId: string;
  orderNumber: string;
  status: string;
  checkoutUrl: string | null;
  checkoutExpiresAt: Date | string | null;
};

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: unknown }).code === "23505";
}

function safeFailureCode(error: unknown): string {
  if (error instanceof Error && /^[A-Z0-9_]{1,80}$/.test(error.message)) {
    return error.message;
  }
  return "PAYMENT_EVENT_PROCESSING_FAILED";
}

@Injectable()
export class MapSubscriptionPaymentService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(ReferralCommissionLedgerService) private readonly ledger: ReferralCommissionLedgerService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
  ) {}

  private ensureSandboxEnabled(): void {
    if (
      this.config.get<string>("NODE_ENV") === "production" ||
      this.config.get<string>("PAYMENTS_MODE", "disabled") !== "sandbox"
    ) {
      throw new ServiceUnavailableException({
        code: "PAYMENT_PROVIDER_NOT_ENABLED",
        message: "Payment processing is disabled. The sandbox is available only in non-production environments.",
      });
    }
  }

  private async findExistingCheckout(userId: string, idempotencyKey: string) {
    return this.database.transaction(async (client) => {
      const result = await client.query<ExistingCheckout>(
        `SELECT
           pt.id AS "paymentTransactionId",
           o.user_id AS "userId",
           o.order_number AS "orderNumber",
           pt.status,
           pt.checkout_url AS "checkoutUrl",
           pt.checkout_expires_at AS "checkoutExpiresAt"
         FROM payment_transactions pt
         JOIN subscription_orders o ON o.id = pt.order_id
         WHERE pt.provider = 'sandbox'
           AND pt.idempotency_key = $1
         LIMIT 1`,
        [idempotencyKey],
      );
      return result.rows[0] ?? null;
    });
  }

  async createMapSubscriptionCheckout(
    userId: string,
    input: MapSubscriptionCheckoutDto,
    idempotencyKey: string,
  ) {
    this.ensureSandboxEnabled();

    if (!idempotencyKey || !/^[A-Za-z0-9._:-]{8,120}$/.test(idempotencyKey)) {
      throw new BadRequestException({
        code: "INVALID_IDEMPOTENCY_KEY",
        message: "Idempotency-Key must contain 8 to 120 safe characters.",
      });
    }

    const existing = await this.findExistingCheckout(userId, idempotencyKey);
    if (existing) {
      if (existing.userId !== userId) {
        throw new ConflictException({
          code: "IDEMPOTENCY_KEY_ALREADY_USED",
          message: "This idempotency key has already been used.",
        });
      }
      if (existing.status === "confirmed") {
        return {
          status: "already_paid" as const,
          orderNumber: existing.orderNumber,
          paymentTransactionId: existing.paymentTransactionId,
        };
      }
      if (existing.status === "pending" && existing.checkoutUrl) {
        return {
          status: "pending" as const,
          orderNumber: existing.orderNumber,
          paymentTransactionId: existing.paymentTransactionId,
          checkoutUrl: existing.checkoutUrl,
          checkoutExpiresAt: existing.checkoutExpiresAt,
          sandbox: true,
        };
      }
      throw new ConflictException({
        code: "IDEMPOTENT_CHECKOUT_NOT_REUSABLE",
        message: "A previous checkout with this idempotency key is no longer reusable. Use a new key for a new attempt.",
      });
    }

    const orderNumber = "DOR-" + randomUUID();
    let created: CreatedCheckout;

    try {
      created = await this.database.transaction(async (client) => {
        const user = await client.query(
          "SELECT id FROM users WHERE id = $1::uuid AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE",
          [userId],
        );
        if (!user.rowCount) {
          throw new UnauthorizedException({
            code: "ACCOUNT_NOT_ELIGIBLE",
            message: "The account is not active or not eligible to purchase a map subscription.",
          });
        }

        const planResult = await client.query<{
          id: string;
          product_code: string;
          duration_months: number;
          version: number;
          amount_minor: string;
          vat_amount_minor: string;
          commission_base_amount_minor: string;
          currency_code: string;
        }>(
          `SELECT
             id,
             product_code,
             duration_months,
             version,
             amount_minor::text AS amount_minor,
             vat_amount_minor::text AS vat_amount_minor,
             commission_base_amount_minor::text AS commission_base_amount_minor,
             currency_code
           FROM map_subscription_plans
           WHERE product_code = 'map_subscription'
             AND duration_months = $1
             AND is_enabled = true
             AND valid_from <= now()
             AND (valid_until IS NULL OR valid_until > now())
           FOR SHARE`,
          [input.durationMonths],
        );
        const plan = planResult.rows[0];
        if (!plan) {
          throw new NotFoundException({
            code: "MAP_SUBSCRIPTION_PLAN_UNAVAILABLE",
            message: "This map subscription duration is not currently offered.",
          });
        }

        // First-touch attribution is immutable; subsequent link codes cannot redirect commission.
        let acquisitionLinkId: string | null = null;
        let attributionId: string | null = null;
        const existingAttribution = await client.query<{ attributionId: string; acquisitionLinkId: string }>(
          `SELECT attribution_id AS "attributionId", acquisition_link_id AS "acquisitionLinkId"
           FROM user_acquisition_attribution WHERE user_id = $1::uuid FOR SHARE`,
          [userId],
        );
        if (existingAttribution.rows[0]) {
          attributionId = existingAttribution.rows[0].attributionId;
          acquisitionLinkId = existingAttribution.rows[0].acquisitionLinkId;
        } else if (input.acquisitionLinkCode) {
          const linkResult = await client.query<{ id: string }>(
            `SELECT id FROM acquisition_links WHERE code = $1 AND disabled_at IS NULL FOR SHARE`,
            [input.acquisitionLinkCode],
          );
          const link = linkResult.rows[0];
          if (!link) throw new BadRequestException({ code: "INVALID_ACQUISITION_LINK", message: "The acquisition link is invalid or disabled." });
          acquisitionLinkId = link.id;
          const attribution = await client.query<{ id: string }>(
            `INSERT INTO acquisition_attributions (user_id, acquisition_link_id, attribution_method, policy_version)
             VALUES ($1::uuid, $2::uuid, 'referral_link', 'referral-v1') RETURNING id`,
            [userId, acquisitionLinkId],
          );
          attributionId = attribution.rows[0].id;
          await client.query(
            `INSERT INTO user_acquisition_attribution (user_id, attribution_id, acquisition_link_id)
             VALUES ($1::uuid, $2::uuid, $3::uuid)`,
            [userId, attributionId, acquisitionLinkId],
          );
        }

        const amount = BigInt(plan.amount_minor);
        const vat = BigInt(plan.vat_amount_minor);
        const commissionBase = BigInt(plan.commission_base_amount_minor);
        if (amount <= 0n || vat < 0n || vat > amount || commissionBase < 0n || commissionBase > amount) {
          throw new ConflictException({
            code: "INVALID_SERVER_SUBSCRIPTION_PRICE",
            message: "The configured subscription price is invalid.",
          });
        }

        const orderResult = await client.query<{ id: string }>(
          `INSERT INTO subscription_orders (
             user_id,
             order_number,
             product_code,
             duration_months,
             amount_minor,
             vat_amount_minor,
             commission_base_amount_minor,
             currency_code,
             acquisition_link_id,
             attribution_id,
             plan_price_id,
             plan_version,
             status
           )
           VALUES (
             $1::uuid, $2, $3, $4, $5, $6, $7, $8, $9::uuid, $10::uuid, $11::uuid, $12, 'pending'
           )
           RETURNING id`,
          [
            userId,
            orderNumber,
            plan.product_code,
            plan.duration_months,
            amount.toString(),
            vat.toString(),
            commissionBase.toString(),
            plan.currency_code,
            acquisitionLinkId,
            attributionId,
            plan.id,
            plan.version,
          ],
        );
        const orderId = orderResult.rows[0].id;

        const paymentResult = await client.query<{ id: string }>(
          `INSERT INTO payment_transactions (
             order_id, provider, amount_minor, currency_code, status, idempotency_key
           )
           VALUES ($1::uuid, 'sandbox', $2, $3, 'pending', $4)
           RETURNING id`,
          [orderId, amount.toString(), plan.currency_code, idempotencyKey],
        );

        return {
          paymentTransactionId: paymentResult.rows[0].id,
          orderId,
          orderNumber,
          amountMinor: amount.toString(),
          currencyCode: plan.currency_code,
        };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const duplicate = await this.findExistingCheckout(userId, idempotencyKey);
        if (duplicate && duplicate.userId !== userId) {
          throw new ConflictException({
            code: "IDEMPOTENCY_KEY_ALREADY_USED",
            message: "This idempotency key has already been used.",
          });
        }
        if (duplicate?.status === "pending" && duplicate.checkoutUrl) {
          return {
            status: "pending" as const,
            orderNumber: duplicate.orderNumber,
            paymentTransactionId: duplicate.paymentTransactionId,
            checkoutUrl: duplicate.checkoutUrl,
            checkoutExpiresAt: duplicate.checkoutExpiresAt,
            sandbox: true,
          };
        }
      }
      throw error;
    }

    try {
      const gatewayCheckout = await this.gateway.createCheckout({
        paymentTransactionId: created.paymentTransactionId,
        orderNumber: created.orderNumber,
        amountMinor: created.amountMinor,
        currencyCode: created.currencyCode,
      });

      await this.database.transaction(async (client) => {
        await client.query(
          `UPDATE payment_transactions
           SET provider_transaction_id = $2,
               checkout_url = $3,
               checkout_expires_at = $4
           WHERE id = $1::uuid AND status = 'pending'`,
          [
            created.paymentTransactionId,
            gatewayCheckout.providerTransactionId,
            gatewayCheckout.checkoutUrl,
            gatewayCheckout.expiresAt,
          ],
        );
      });

      return {
        status: "pending" as const,
        orderNumber: created.orderNumber,
        paymentTransactionId: created.paymentTransactionId,
        checkoutUrl: gatewayCheckout.checkoutUrl,
        checkoutExpiresAt: gatewayCheckout.expiresAt,
        sandbox: true,
      };
    } catch {
      await this.database.transaction(async (client) => {
        await client.query(
          "UPDATE payment_transactions SET status = 'failed' WHERE id = $1::uuid AND status = 'pending'",
          [created.paymentTransactionId],
        );
        await client.query(
          "UPDATE subscription_orders SET status = 'failed' WHERE id = $1::uuid AND status = 'pending'",
          [created.orderId],
        );
      });
      throw new ServiceUnavailableException({
        code: "SANDBOX_CHECKOUT_CREATION_FAILED",
        message: "The sandbox checkout could not be created.",
      });
    }
  }

  async processSandboxWebhook(rawBody: Buffer | undefined, signature: string | undefined) {
    this.ensureSandboxEnabled();
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || rawBody.length > 64 * 1024) {
      throw new BadRequestException({
        code: "INVALID_PAYMENT_WEBHOOK_BODY",
        message: "The payment webhook body is empty or too large.",
      });
    }
    if (!signature || !this.gateway.verifyWebhookSignature(rawBody, signature)) {
      throw new UnauthorizedException({
        code: "INVALID_PAYMENT_WEBHOOK_SIGNATURE",
        message: "The payment webhook signature is invalid.",
      });
    }

    let event: SandboxPaymentEvent;
    try {
      event = this.gateway.parseWebhook(rawBody);
    } catch {
      throw new BadRequestException({
        code: "INVALID_PAYMENT_WEBHOOK_EVENT",
        message: "The payment webhook event is invalid.",
      });
    }

    const payloadHash = createHash("sha256").update(rawBody).digest("hex");
    const claim = await this.database.transaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO payment_webhook_receipts (
           provider, provider_event_id, event_type, payload_hash,
           processing_status, processing_started_at, attempt_count
         )
         VALUES ('sandbox', $1, $2, $3, 'processing', now(), 1)
         ON CONFLICT (provider, provider_event_id) DO NOTHING
         RETURNING id`,
        [event.eventId, event.eventType, payloadHash],
      );

      if (inserted.rows[0]) {
        return { id: inserted.rows[0].id, alreadyProcessed: false };
      }

      const existing = await client.query<{
        id: string;
        payload_hash: string;
        processing_status: string;
      }>(
        `SELECT id, payload_hash, processing_status
         FROM payment_webhook_receipts
         WHERE provider = 'sandbox' AND provider_event_id = $1
         FOR UPDATE`,
        [event.eventId],
      );
      const receipt = existing.rows[0];
      if (!receipt) {
        throw new ConflictException({ code: "PAYMENT_WEBHOOK_RECEIPT_NOT_FOUND" });
      }
      if (receipt.payload_hash !== payloadHash) {
        throw new ConflictException({
          code: "PAYMENT_WEBHOOK_EVENT_ID_REUSED",
          message: "The provider event ID was reused with a different payload.",
        });
      }
      if (receipt.processing_status === "processed" || receipt.processing_status === "ignored") {
        return { id: receipt.id, alreadyProcessed: true };
      }

      await client.query(
        `UPDATE payment_webhook_receipts
         SET processing_status = 'processing',
             processing_started_at = now(),
             attempt_count = attempt_count + 1,
             failure_code = NULL
         WHERE id = $1::uuid`,
        [receipt.id],
      );
      return { id: receipt.id, alreadyProcessed: false };
    });

    if (claim.alreadyProcessed) {
      return { status: "duplicate_ignored" as const, eventId: event.eventId };
    }

    try {
      if (event.eventType === "payment.succeeded") {
        const payment = await this.confirmSandboxPayment(event);
        await this.ledger.recordConfirmedSale(payment.orderId, payment.paymentTransactionId);
        await this.activateMapSubscription(payment.orderId);
      } else {
        await this.failSandboxPayment(event);
      }

      await this.database.transaction(async (client) => {
        await client.query(
          `UPDATE payment_webhook_receipts
           SET processing_status = 'processed', processed_at = now(), failure_code = NULL
           WHERE id = $1::uuid`,
          [claim.id],
        );
      });
      return { status: "processed" as const, eventId: event.eventId };
    } catch (error) {
      await this.database.transaction(async (client) => {
        await client.query(
          `UPDATE payment_webhook_receipts
           SET processing_status = 'failed', failure_code = $2
           WHERE id = $1::uuid AND processing_status = 'processing'`,
          [claim.id, safeFailureCode(error)],
        );
      }).catch(() => undefined);
      throw error;
    }
  }

  private async confirmSandboxPayment(event: SandboxPaymentEvent) {
    return this.database.transaction(async (client) => {
      const reference = await client.query<{ order_id: string }>(
        `SELECT order_id
         FROM payment_transactions
         WHERE provider = 'sandbox' AND provider_transaction_id = $1`,
        [event.providerTransactionId],
      );
      const orderId = reference.rows[0]?.order_id;
      if (!orderId) {
        throw new NotFoundException({ code: "SANDBOX_PAYMENT_NOT_FOUND" });
      }

      const orderResult = await client.query<{
        id: string;
        order_number: string;
        status: string;
        amount_minor: string;
        currency_code: string;
      }>(
        `SELECT id, order_number, status, amount_minor::text AS amount_minor, currency_code
         FROM subscription_orders
         WHERE id = $1::uuid
         FOR UPDATE`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order || order.order_number !== event.orderNumber) {
        throw new ConflictException({ code: "SANDBOX_PAYMENT_ORDER_MISMATCH" });
      }

      const paymentResult = await client.query<{
        id: string;
        amount_minor: string;
        currency_code: string;
        status: string;
        verified_at: Date | string | null;
      }>(
        `SELECT id, amount_minor::text AS amount_minor, currency_code, status, verified_at
         FROM payment_transactions
         WHERE provider = 'sandbox'
           AND provider_transaction_id = $1
           AND order_id = $2::uuid
         FOR UPDATE`,
        [event.providerTransactionId, orderId],
      );
      const payment = paymentResult.rows[0];
      if (!payment) throw new NotFoundException({ code: "SANDBOX_PAYMENT_NOT_FOUND" });
      if (
        payment.amount_minor !== event.amountMinor ||
        order.amount_minor !== event.amountMinor ||
        payment.currency_code !== event.currencyCode ||
        order.currency_code !== event.currencyCode
      ) {
        throw new ConflictException({ code: "SANDBOX_PAYMENT_AMOUNT_OR_CURRENCY_MISMATCH" });
      }

      if (payment.status === "confirmed" && payment.verified_at) {
        return { orderId, paymentTransactionId: payment.id };
      }
      if (payment.status !== "pending" || order.status !== "pending") {
        throw new ConflictException({ code: "PAYMENT_ORDER_NOT_PENDING" });
      }

      await client.query(
        `UPDATE payment_transactions
         SET status = 'confirmed', verified_at = now(), provider_reference = $2
         WHERE id = $1::uuid AND status = 'pending'`,
        [payment.id, event.providerReference],
      );
      await client.query(
        `UPDATE subscription_orders
         SET status = 'paid', paid_at = now()
         WHERE id = $1::uuid AND status = 'pending'`,
        [orderId],
      );

      await client.query(
        `INSERT INTO audit_logs (action, target_type, target_id, metadata)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [
          "finance.payment.sandbox_confirmed",
          "subscription_order",
          orderId,
          JSON.stringify({
            paymentTransactionId: payment.id,
            provider: "sandbox",
            providerReference: event.providerReference,
          }),
        ],
      );

      return { orderId, paymentTransactionId: payment.id };
    });
  }

  private async failSandboxPayment(event: SandboxPaymentEvent): Promise<void> {
    await this.database.transaction(async (client) => {
      const reference = await client.query<{ order_id: string }>(
        `SELECT order_id
         FROM payment_transactions
         WHERE provider = 'sandbox' AND provider_transaction_id = $1`,
        [event.providerTransactionId],
      );
      const orderId = reference.rows[0]?.order_id;
      if (!orderId) throw new NotFoundException({ code: "SANDBOX_PAYMENT_NOT_FOUND" });

      const orderResult = await client.query<{ id: string; status: string; order_number: string }>(
        "SELECT id, status, order_number FROM subscription_orders WHERE id = $1::uuid FOR UPDATE",
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order || order.order_number !== event.orderNumber) {
        throw new ConflictException({ code: "SANDBOX_PAYMENT_ORDER_MISMATCH" });
      }

      const paymentResult = await client.query<{
        id: string;
        status: string;
        amount_minor: string;
        currency_code: string;
      }>(
        `SELECT id, status, amount_minor::text AS amount_minor, currency_code
         FROM payment_transactions
         WHERE provider = 'sandbox'
           AND provider_transaction_id = $1
           AND order_id = $2::uuid
         FOR UPDATE`,
        [event.providerTransactionId, orderId],
      );
      const payment = paymentResult.rows[0];
      if (!payment) throw new NotFoundException({ code: "SANDBOX_PAYMENT_NOT_FOUND" });
      if (
        payment.amount_minor !== event.amountMinor ||
        payment.currency_code !== event.currencyCode
      ) {
        throw new ConflictException({ code: "SANDBOX_PAYMENT_AMOUNT_OR_CURRENCY_MISMATCH" });
      }

      // A late failure event must never downgrade a payment already confirmed.
      if (payment.status === "confirmed") return;
      if (payment.status === "pending" && order.status === "pending") {
        await client.query(
          "UPDATE payment_transactions SET status = 'failed' WHERE id = $1::uuid AND status = 'pending'",
          [payment.id],
        );
        await client.query(
          "UPDATE subscription_orders SET status = 'failed' WHERE id = $1::uuid AND status = 'pending'",
          [orderId],
        );
      }
    });
  }

  private async activateMapSubscription(orderId: string) {
    return this.database.transaction(async (client) => {
      const orderResult = await client.query<{
        user_id: string;
        product_code: string;
        duration_months: number;
        status: string;
      }>(
        `SELECT user_id, product_code, duration_months, status
         FROM subscription_orders
         WHERE id = $1::uuid
         FOR UPDATE`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order || order.status !== "paid" || order.product_code !== "map_subscription") {
        throw new ConflictException({ code: "MAP_SUBSCRIPTION_ORDER_NOT_ACTIVATABLE" });
      }

      const user = await client.query(
        "SELECT id FROM users WHERE id = $1::uuid AND status = 'active' FOR UPDATE",
        [order.user_id],
      );
      if (!user.rowCount) {
        throw new ConflictException({ code: "MAP_SUBSCRIPTION_USER_NOT_ACTIVE" });
      }

      const existing = await client.query<{ id: string }>(
        "SELECT id FROM user_map_subscriptions WHERE source_order_id = $1::uuid",
        [orderId],
      );
      if (existing.rows[0]) return { activated: false, subscriptionId: existing.rows[0].id };

      const inserted = await client.query<{ id: string; starts_at: Date; expires_at: Date }>(
        `INSERT INTO user_map_subscriptions (
           user_id, source_order_id, plan_code, duration_months, starts_at, expires_at, status
         )
         SELECT
           $1::uuid,
           $2::uuid,
           $3,
           $4,
           GREATEST(now(), COALESCE(MAX(expires_at), now())),
           GREATEST(now(), COALESCE(MAX(expires_at), now())) + make_interval(months => $4::int),
           'active'
         FROM user_map_subscriptions
         WHERE user_id = $1::uuid
           AND status = 'active'
           AND expires_at > now()
         ON CONFLICT (source_order_id) DO NOTHING
         RETURNING id, starts_at, expires_at`,
        [order.user_id, orderId, order.product_code, order.duration_months],
      );

      if (inserted.rows[0]) {
        await client.query(
          `INSERT INTO audit_logs (action, target_type, target_id, metadata)
           VALUES ($1, $2, $3, $4::jsonb)`,
          [
            "map_subscription.entitlement.activated",
            "subscription_order",
            orderId,
            JSON.stringify({
              subscriptionId: inserted.rows[0].id,
              userId: order.user_id,
              durationMonths: order.duration_months,
              startsAt: inserted.rows[0].starts_at,
              expiresAt: inserted.rows[0].expires_at,
            }),
          ],
        );
        return {
          activated: true,
          subscriptionId: inserted.rows[0].id,
          startsAt: inserted.rows[0].starts_at,
          expiresAt: inserted.rows[0].expires_at,
        };
      }

      const duplicate = await client.query<{ id: string }>(
        "SELECT id FROM user_map_subscriptions WHERE source_order_id = $1::uuid",
        [orderId],
      );
      if (duplicate.rows[0]) return { activated: false, subscriptionId: duplicate.rows[0].id };
      throw new ConflictException({ code: "MAP_SUBSCRIPTION_ENTITLEMENT_NOT_CREATED" });
    });
  }
  /**
   * Returns map access computed from server time and the authenticated account.
   * Client clocks and client-supplied user IDs are never trusted.
   */
  async getMyMapAccess(userId: string) {
    return this.database.transaction(async (client) => {
      const result = await client.query<{
        id: string | null;
        plan_code: string | null;
        duration_months: number | null;
        starts_at: Date | string | null;
        expires_at: Date | string | null;
        checked_at: Date | string;
      }>(
        `WITH clock AS (
           SELECT now() AS checked_at
         )
         SELECT
           clock.checked_at,
           entitlement.id,
           entitlement.plan_code,
           entitlement.duration_months,
           entitlement.starts_at,
           entitlement.expires_at
         FROM clock
         LEFT JOIN LATERAL (
           SELECT id, plan_code, duration_months, starts_at, expires_at
           FROM user_map_subscriptions
           WHERE user_id = $1::uuid
             AND status = 'active'
             AND starts_at <= clock.checked_at
             AND expires_at > clock.checked_at
           ORDER BY expires_at DESC, created_at DESC
           LIMIT 1
         ) entitlement ON true`,
        [userId],
      );

      const row = result.rows[0];
      if (!row?.id) {
        return {
          hasMapAccess: false,
          subscription: null,
          checkedAt: row?.checked_at ?? null,
        };
      }

      return {
        hasMapAccess: true,
        subscription: {
          id: row.id,
          planCode: row.plan_code,
          durationMonths: row.duration_months,
          startsAt: row.starts_at,
          expiresAt: row.expires_at,
        },
        checkedAt: row.checked_at,
      };
    });
  }

}

