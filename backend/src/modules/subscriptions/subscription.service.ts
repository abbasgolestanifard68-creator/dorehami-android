import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import { PaymentProviderRegistry } from "../payments/payment-provider.registry";
import type { VerifiedPaymentCallback } from "../payments/payment-provider.types";
import type { UpsertSubscriptionPlanDto, UpdateSubscriptionPlanDto } from "./dto/upsert-subscription-plan.dto";

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;

type AvailabilityRow = {
  threshold_reached_at: Date | null;
  purchase_opens_at: Date | null;
  purchase_available: boolean;
  has_active_subscription: boolean;
};

@Injectable()
export class SubscriptionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly paymentProviders: PaymentProviderRegistry,
  ) {}

  async getAvailability(userId: string) {
    const result = await this.database.transaction((client) =>
      client.query<AvailabilityRow>(
        `SELECT
           threshold_event.threshold_reached_at,
           CASE
             WHEN threshold_event.threshold_reached_at IS NULL THEN NULL
             ELSE threshold_event.threshold_reached_at + make_interval(days => policy.grace_period_days::int)
           END AS purchase_opens_at,
           (
             threshold_event.threshold_reached_at IS NOT NULL
             AND now() >= threshold_event.threshold_reached_at + make_interval(days => policy.grace_period_days::int)
           ) AS purchase_available,
           EXISTS (
             SELECT 1
             FROM user_entitlements entitlement
             WHERE entitlement.user_id = $1
               AND entitlement.entitlement_key = 'map'
               AND entitlement.revoked_at IS NULL
               AND entitlement.starts_at <= now()
               AND entitlement.expires_at > now()
           ) AS has_active_subscription
         FROM map_access_policy policy
         LEFT JOIN map_access_threshold_events threshold_event ON threshold_event.id = 1
         WHERE policy.id = 1`,
        [userId],
      ),
    );
    const row = result.rows[0];
    if (!row) {
      throw new ServiceUnavailableException({
        code: "MAP_ACCESS_POLICY_UNAVAILABLE",
        message: "Map access policy is not available.",
      });
    }
    return {
      purchaseAvailable: row.purchase_available === true,
      hasActiveSubscription: row.has_active_subscription === true,
    };
  }

  async listPlans(userId: string) {
    const availability = await this.getAvailability(userId);
    if (!availability.purchaseAvailable) return [];
    const result = await this.database.transaction((client) =>
      client.query<{
        id: string;
        plan_key: string;
        duration_months: number;
        price_irr: string;
        currency: string;
      }>(
        `SELECT id, plan_key, duration_months, price_irr, currency
         FROM subscription_plans
         WHERE is_active = true AND price_irr IS NOT NULL
         ORDER BY duration_months ASC`,
      ),
    );
    return result.rows.map((row) => ({
      id: row.id,
      planKey: row.plan_key,
      durationMonths: row.duration_months,
      priceIrr: Number(row.price_irr),
      currency: row.currency,
    }));
  }

  async getMySubscriptions(userId: string) {
    const result = await this.database.transaction((client) =>
      client.query<{
        id: string;
        entitlement_key: string;
        starts_at: Date;
        expires_at: Date;
        revoked_at: Date | null;
        order_id: string;
        amount_irr_snapshot: string;
        currency_snapshot: string;
        status: string;
      }>(
        `SELECT entitlement.id, entitlement.entitlement_key, entitlement.starts_at,
                entitlement.expires_at, entitlement.revoked_at,
                orders.id AS order_id, orders.amount_irr_snapshot,
                orders.currency_snapshot, orders.status
         FROM user_entitlements entitlement
         JOIN subscription_orders orders ON orders.id = entitlement.source_order_id
         WHERE entitlement.user_id = $1
         ORDER BY entitlement.created_at DESC
         LIMIT 100`,
        [userId],
      ),
    );
    const now = Date.now();
    return result.rows.map((row) => ({
      id: row.id,
      entitlement: row.entitlement_key,
      startsAt: row.starts_at.toISOString(),
      expiresAt: row.expires_at.toISOString(),
      active: row.revoked_at === null && row.starts_at.getTime() <= now && row.expires_at.getTime() > now,
      revoked: row.revoked_at !== null,
      order: {
        id: row.order_id,
        amountIrr: Number(row.amount_irr_snapshot),
        currency: row.currency_snapshot,
        status: row.status,
      },
    }));
  }

  async recordThresholdReached(
    eligibleAccountCount: number,
    eligibilityPolicyVersion: string,
  ): Promise<{ recorded: boolean; thresholdReachedAt: string | null }> {
    if (!Number.isSafeInteger(eligibleAccountCount) || eligibleAccountCount < 200_000) {
      throw new BadRequestException({
        code: "MAP_THRESHOLD_NOT_REACHED",
        message: "The eligible-account count has not reached the configured threshold.",
      });
    }
    if (!eligibilityPolicyVersion.trim() || eligibilityPolicyVersion.length > 64) {
      throw new BadRequestException({
        code: "INVALID_ELIGIBILITY_POLICY_VERSION",
        message: "A valid eligibility policy version is required.",
      });
    }
    const result = await this.database.transaction(async (client) => {
      const inserted = await client.query<{ threshold_reached_at: Date }>(
        `INSERT INTO map_access_threshold_events
           (id, eligible_count_at_threshold, eligibility_policy_version)
         VALUES (1, $1, $2)
         ON CONFLICT (id) DO NOTHING
         RETURNING threshold_reached_at`,
        [eligibleAccountCount, eligibilityPolicyVersion],
      );
      if (inserted.rows[0]) {
        await client.query(
          "INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata) VALUES (NULL, 'map.access.threshold.reached', 'map_access_threshold', '1', $1::jsonb)",
          [JSON.stringify({ eligibleAccountCount, eligibilityPolicyVersion, thresholdReachedAt: inserted.rows[0].threshold_reached_at.toISOString() })],
        );
      }
      return inserted;
    });
    if (result.rows[0]) {
      return { recorded: true, thresholdReachedAt: result.rows[0].threshold_reached_at.toISOString() };
    }
    const existing = await this.database.transaction((client) =>
      client.query<{ threshold_reached_at: Date }>(
        "SELECT threshold_reached_at FROM map_access_threshold_events WHERE id = 1",
      ),
    );
    return {
      recorded: false,
      thresholdReachedAt: existing.rows[0]?.threshold_reached_at.toISOString() ?? null,
    };
  }

  async createOrder(userId: string, planId: string, idempotencyKey: string) {
    if (!IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException({
        code: "INVALID_IDEMPOTENCY_KEY",
        message: "A 43–128 character high-entropy base64url Idempotency-Key is required.",
      });
    }
    const availability = await this.getAvailability(userId);
    if (!availability.purchaseAvailable) {
      throw new ForbiddenException({
        code: "SUBSCRIPTION_PURCHASE_NOT_AVAILABLE",
        message: "Map subscription purchases are not available yet.",
      });
    }

    // No provider is registered in this build. Fail before creating a dangling order.
    const provider = this.paymentProviders.getDefault();

    const order = await this.database.transaction(async (client) => {
      const existing = await client.query<{
        id: string;
        plan_id: string;
        amount_irr_snapshot: string;
        currency_snapshot: string;
        status: string;
        payment_provider: string | null;
      }>(
        "SELECT id, plan_id, amount_irr_snapshot, currency_snapshot, status, payment_provider FROM subscription_orders WHERE user_id = $1 AND idempotency_key = $2 FOR UPDATE",
        [userId, idempotencyKey],
      );
      if (existing.rows[0]) {
        const prior = existing.rows[0];
        if (prior.plan_id !== planId) {
          throw new ConflictException({ code: "IDEMPOTENCY_KEY_REUSED", message: "This Idempotency-Key was already used for a different plan." });
        }
        if (prior.status !== "pending") {
          throw new ConflictException({ code: "SUBSCRIPTION_ORDER_NOT_PENDING", message: "This order is no longer pending." });
        }
        if (prior.payment_provider && prior.payment_provider !== provider.key) {
          throw new ConflictException({ code: "PAYMENT_PROVIDER_MISMATCH", message: "The pending order belongs to a different payment provider." });
        }
        return { id: prior.id, amountIrr: Number(prior.amount_irr_snapshot), currency: prior.currency_snapshot };
      }

      // Lock the plan while taking the immutable price/duration snapshot.
      const planResult = await client.query<{
        id: string;
        plan_key: string;
        duration_months: number;
        price_irr: string;
        currency: string;
      }>(
        `SELECT id, plan_key, duration_months, price_irr, currency
         FROM subscription_plans
         WHERE id = $1 AND is_active = true AND price_irr IS NOT NULL
         FOR SHARE`,
        [planId],
      );
      const plan = planResult.rows[0];
      if (!plan) throw new NotFoundException({ code: "SUBSCRIPTION_PLAN_NOT_FOUND", message: "The selected plan is not available." });

      const attributionResult = await client.query<{ acquisition_link_id: string; manager_user_id: string }>(
        `SELECT attribution.acquisition_link_id, attribution.manager_user_id
         FROM referral_attributions attribution
         WHERE attribution.referred_user_id = $1
         LIMIT 1
         FOR SHARE`,
        [userId],
      );
      const attribution = attributionResult.rows[0] ?? null;

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO subscription_orders
           (user_id, plan_id, plan_key_snapshot, duration_months_snapshot,
            amount_irr_snapshot, currency_snapshot, idempotency_key,
            referral_link_id, referral_manager_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (user_id, idempotency_key) DO NOTHING
         RETURNING id`,
        [userId, plan.id, plan.plan_key, plan.duration_months, plan.price_irr, plan.currency,
          idempotencyKey, attribution?.acquisition_link_id ?? null, attribution?.manager_user_id ?? null],
      );
      if (!inserted.rows[0]) {
        const raced = await client.query<{
          id: string;
          plan_id: string;
          amount_irr_snapshot: string;
          currency_snapshot: string;
          status: string;
          payment_provider: string | null;
        }>(
          "SELECT id, plan_id, amount_irr_snapshot, currency_snapshot, status, payment_provider FROM subscription_orders WHERE user_id = $1 AND idempotency_key = $2 FOR UPDATE",
          [userId, idempotencyKey],
        );
        const prior = raced.rows[0];
        if (!prior || prior.plan_id !== planId || prior.status !== "pending") {
          throw new ConflictException({ code: "IDEMPOTENCY_KEY_REUSED", message: "This Idempotency-Key is already bound to another or completed order." });
        }
        if (prior.payment_provider && prior.payment_provider !== provider.key) {
          throw new ConflictException({ code: "PAYMENT_PROVIDER_MISMATCH", message: "The pending order belongs to a different payment provider." });
        }
        return { id: prior.id, amountIrr: Number(prior.amount_irr_snapshot), currency: prior.currency_snapshot };
      }

      const orderId = inserted.rows[0].id;
      await client.query(
        "INSERT INTO subscription_events(user_id, order_id, event_type, metadata) VALUES ($1, $2, 'order_created', $3::jsonb)",
        [userId, orderId, JSON.stringify({ planKey: plan.plan_key, durationMonths: plan.duration_months })],
      );
      return { id: orderId, amountIrr: Number(plan.price_irr), currency: plan.currency };
    });

    // Provider adapters must use orderId as their idempotency key. A failed checkout
    // request can be retried without creating a second provider-side charge.
    const checkout = await provider.createCheckout({
      orderId: order.id,
      amountIrr: order.amountIrr,
      currency: "IRR",
      description: "اشتراک نقشه دورهمی",
    });
    let redirect: URL;
    try {
      redirect = new URL(checkout.redirectUrl);
    } catch {
      throw new ServiceUnavailableException({ code: "PAYMENT_CHECKOUT_INVALID", message: "The payment provider returned an invalid checkout URL." });
    }
    if (redirect.protocol !== "https:" || redirect.username || redirect.password ||
        !checkout.providerOrderId || checkout.providerOrderId.length > 160) {
      throw new ServiceUnavailableException({ code: "PAYMENT_CHECKOUT_INVALID", message: "The payment provider returned invalid checkout details." });
    }
    const persisted = await this.database.transaction((client) =>
      client.query<{ id: string }>(
        `UPDATE subscription_orders
         SET payment_provider = $2, provider_order_id = $3, updated_at = now()
         WHERE id = $1 AND status = 'pending'
           AND (payment_provider IS NULL OR payment_provider = $2)
           AND (provider_order_id IS NULL OR provider_order_id = $3)
         RETURNING id`,
        [order.id, provider.key, checkout.providerOrderId],
      ),
    );
    if (!persisted.rows[0]) {
      throw new ConflictException({ code: "PAYMENT_CHECKOUT_REFERENCE_CONFLICT", message: "The checkout reference could not be safely attached to this order." });
    }
    return {
      orderId: order.id,
      status: "pending",
      amountIrr: order.amountIrr,
      currency: "IRR",
      redirectUrl: checkout.redirectUrl,
    };
  }

  async handlePaymentCallback(
    providerKey: string,
    payload: Record<string, unknown>,
    signature: string,
  ) {
    const provider = this.paymentProviders.get(providerKey);
    const verified = await provider.verifyCallback(payload, signature);
    return this.applyVerifiedPayment(providerKey, verified);
  }

  private async applyVerifiedPayment(providerKey: string, payment: VerifiedPaymentCallback) {
    if (!payment.providerOrderId || !payment.transactionId || !Number.isSafeInteger(payment.amountIrr) || payment.amountIrr <= 0 || payment.currency !== "IRR") {
      throw new BadRequestException({ code: "INVALID_PAYMENT_CALLBACK", message: "The verified payment data is incomplete or invalid." });
    }

    return this.database.transaction(async (client) => {
      const orderResult = await client.query<{
        id: string;
        user_id: string;
        status: string;
        amount_irr_snapshot: string;
        currency_snapshot: string;
        duration_months_snapshot: number;
        referral_manager_user_id: string | null;
      }>(
        `SELECT id, user_id, status, amount_irr_snapshot, currency_snapshot, duration_months_snapshot,
                referral_manager_user_id
         FROM subscription_orders
         WHERE payment_provider = $1 AND provider_order_id = $2
         FOR UPDATE`,
        [providerKey, payment.providerOrderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new NotFoundException({ code: "SUBSCRIPTION_ORDER_NOT_FOUND", message: "The payment order was not found." });
      if (order.status === "paid") return { status: "paid", duplicate: true };
      if (order.status === "payment_failed") return { status: "payment_failed", duplicate: true };
      if (order.status !== "pending") {
        throw new ConflictException({ code: "SUBSCRIPTION_ORDER_NOT_PENDING", message: "The order is no longer payable." });
      }
      if (Number(order.amount_irr_snapshot) !== payment.amountIrr || order.currency_snapshot !== payment.currency) {
        throw new ConflictException({ code: "PAYMENT_AMOUNT_MISMATCH", message: "The verified payment amount does not match the order." });
      }

      if (payment.status === "failed") {
        const failedTransaction = await client.query<{ id: string }>(
          "INSERT INTO payment_transactions(order_id, provider, provider_transaction_id, amount_irr, currency, status, signature_verified, verified_at) VALUES ($1, $2, $3, $4, $5, 'failed', true, now()) ON CONFLICT (provider, provider_transaction_id) DO NOTHING RETURNING id",
          [order.id, providerKey, payment.transactionId, payment.amountIrr, payment.currency],
        );
        if (!failedTransaction.rows[0]) {
          const existingFailure = await client.query<{ order_id: string; status: string }>(
            "SELECT order_id, status FROM payment_transactions WHERE provider = $1 AND provider_transaction_id = $2",
            [providerKey, payment.transactionId],
          );
          if (existingFailure.rows[0]?.order_id !== order.id || existingFailure.rows[0]?.status !== "failed") {
            throw new ConflictException({ code: "PAYMENT_TRANSACTION_REPLAYED", message: "The payment transaction is already bound to another order or state." });
          }
        }
        await client.query(
          "UPDATE subscription_orders SET status = 'payment_failed', updated_at = now() WHERE id = $1 AND status = 'pending'",
          [order.id],
        );
        await client.query(
          "INSERT INTO subscription_events(user_id, order_id, event_type, metadata) VALUES ($1, $2, 'payment_failed', $3::jsonb)",
          [order.user_id, order.id, JSON.stringify({ provider: providerKey, transactionId: payment.transactionId })],
        );
        return { status: "payment_failed", duplicate: false };
      }

      const transactionInsert = await client.query<{ id: string }>(
        `INSERT INTO payment_transactions
           (order_id, provider, provider_transaction_id, amount_irr, currency, status, signature_verified, verified_at)
         VALUES ($1, $2, $3, $4, $5, 'verified', true, now())
         ON CONFLICT (provider, provider_transaction_id) DO NOTHING
         RETURNING id`,
        [order.id, providerKey, payment.transactionId, payment.amountIrr, payment.currency],
      );
      if (!transactionInsert.rows[0]) {
        const existingTransaction = await client.query<{ order_id: string; status: string }>(
          "SELECT order_id, status FROM payment_transactions WHERE provider = $1 AND provider_transaction_id = $2",
          [providerKey, payment.transactionId],
        );
        if (existingTransaction.rows[0]?.order_id !== order.id || existingTransaction.rows[0]?.status !== "verified") {
          throw new ConflictException({ code: "PAYMENT_TRANSACTION_REPLAYED", message: "The payment transaction is already bound to another order or state." });
        }
      }

      await client.query(
        "UPDATE subscription_orders SET status = 'paid', paid_at = now(), updated_at = now() WHERE id = $1 AND status = 'pending'",
        [order.id],
      );

      if (order.referral_manager_user_id) {
        const managerGrossShareIrr = Math.floor(payment.amountIrr / 2);
        const withholdingIrr = Math.floor(managerGrossShareIrr / 10);
        const netAmountIrr = managerGrossShareIrr - withholdingIrr;
        await client.query(
          `INSERT INTO acquisition_commission_ledger
             (manager_user_id, order_id, entry_type, sale_amount_irr,
              manager_gross_share_irr, withholding_irr, net_amount_irr, available_at)
           VALUES ($1, $2, 'commission_credit', $3, $4, $5, $6,
             now() + make_interval(days => COALESCE(
               (SELECT settlement_hold_days FROM acquisition_wallet_policy WHERE id = 1), 0
             )))
           ON CONFLICT (order_id) WHERE entry_type = 'commission_credit' DO NOTHING`,
          [order.referral_manager_user_id, order.id, payment.amountIrr,
            managerGrossShareIrr, withholdingIrr, netAmountIrr],
        );
        await client.query(
          `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
           VALUES (NULL, 'acquisition.commission.credited', 'subscription_order', $1, $2::jsonb)`,
          [order.id, JSON.stringify({
            managerUserId: order.referral_manager_user_id,
            saleAmountIrr: payment.amountIrr,
            managerGrossShareIrr,
            withholdingIrr,
            managerNetCommissionIrr: netAmountIrr,
          })],
        );
      }
      const entitlementStart = await client.query<{ starts_at: Date }>(
        `SELECT GREATEST(
           now(),
           COALESCE(MAX(expires_at), now())
         ) AS starts_at
         FROM user_entitlements
         WHERE user_id = $1 AND entitlement_key = 'map' AND revoked_at IS NULL`,
        [order.user_id],
      );
      const startsAt = entitlementStart.rows[0]?.starts_at ?? new Date();
      const entitlement = await client.query<{ id: string }>(
        `INSERT INTO user_entitlements
           (user_id, entitlement_key, source_order_id, starts_at, expires_at)
         VALUES ($1, 'map', $2, $3, $3 + make_interval(months => $4::int))
         RETURNING id`,
        [order.user_id, order.id, startsAt, order.duration_months_snapshot],
      );
      await client.query(
        "INSERT INTO subscription_events(user_id, order_id, event_type, metadata) VALUES ($1, $2, 'payment_verified', $3::jsonb), ($1, $2, 'entitlement_activated', $4::jsonb)",
        [
          order.user_id,
          order.id,
          JSON.stringify({ provider: providerKey, transactionId: payment.transactionId, amountIrr: payment.amountIrr }),
          JSON.stringify({ entitlementId: entitlement.rows[0]?.id, startsAt: startsAt.toISOString(), durationMonths: order.duration_months_snapshot }),
        ],
      );
      await client.query(
        "INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata) VALUES (NULL, 'subscription.payment.verified', 'subscription_order', $1, $2::jsonb)",
        [order.id, JSON.stringify({ provider: providerKey, transactionId: payment.transactionId })],
      );
      return { status: "paid", duplicate: false, entitlementId: entitlement.rows[0]?.id };
    });
  }

  async createPlan(dto: UpsertSubscriptionPlanDto, actorUserId: string) {
    const active = dto.isActive ?? (dto.priceIrr != null);
    if (active && (dto.priceIrr == null || dto.priceIrr <= 0)) {
      throw new BadRequestException({ code: "INVALID_SUBSCRIPTION_PRICE", message: "An active plan must have a positive IRR price." });
    }
    try {
      const result = await this.database.transaction(async (client) => {
      const inserted = await client.query<{ id: string; plan_key: string; duration_months: number; price_irr: string | null; is_active: boolean }>(
        `INSERT INTO subscription_plans(plan_key, duration_months, price_irr, currency, is_active)
         VALUES ($1, $2, $3, 'IRR', $4)
         RETURNING id, plan_key, duration_months, price_irr, is_active`,
        [dto.planKey, dto.durationMonths, dto.priceIrr ?? null, active],
      );
      const plan = inserted.rows[0];
      await client.query(
        "INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata) VALUES ($1, 'subscription.plan.created', 'subscription_plan', $2, $3::jsonb)",
        [actorUserId, plan.id, JSON.stringify({ planKey: plan.plan_key, durationMonths: plan.duration_months, priceIrr: plan.price_irr, isActive: plan.is_active })],
      );
        return plan;
      });
      return result;
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        throw new ConflictException({ code: "SUBSCRIPTION_PLAN_ALREADY_EXISTS", message: "A plan with this key or duration already exists." });
      }
      throw error;
    }
  }

  async updatePlan(planId: string, dto: UpdateSubscriptionPlanDto, actorUserId: string) {
    return this.database.transaction(async (client) => {
      const currentResult = await client.query<{ id: string; plan_key: string; duration_months: number; price_irr: string | null; is_active: boolean }>(
        "SELECT id, plan_key, duration_months, price_irr, is_active FROM subscription_plans WHERE id = $1 FOR UPDATE",
        [planId],
      );
      const current = currentResult.rows[0];
      if (!current) throw new NotFoundException({ code: "SUBSCRIPTION_PLAN_NOT_FOUND", message: "The subscription plan was not found." });
      const nextPrice = dto.priceIrr === undefined ? current.price_irr : dto.priceIrr;
      const nextActive = dto.isActive ?? current.is_active;
      if (nextActive && (nextPrice == null || Number(nextPrice) <= 0)) {
        throw new BadRequestException({ code: "INVALID_SUBSCRIPTION_PRICE", message: "An active plan must have a positive IRR price." });
      }
      const updated = await client.query(
        `UPDATE subscription_plans
         SET price_irr = $2, is_active = $3, updated_at = now()
         WHERE id = $1
         RETURNING id, plan_key, duration_months, price_irr, is_active`,
        [planId, nextPrice, nextActive],
      );
      await client.query(
        "INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata) VALUES ($1, 'subscription.plan.updated', 'subscription_plan', $2, $3::jsonb)",
        [actorUserId, planId, JSON.stringify({ previousPriceIrr: current.price_irr, nextPriceIrr: nextPrice, previousActive: current.is_active, nextActive })],
      );
      return updated.rows[0];
    });
  }

  async getFinanceReport(from?: string, to?: string) {
    const fromTime = from ? Date.parse(from) : undefined;
    const toTime = to ? Date.parse(to) : Date.now();
    if (fromTime !== undefined && (!Number.isFinite(fromTime) || fromTime >= toTime)) {
      throw new BadRequestException({ code: "INVALID_DATE_RANGE", message: "The report start must be earlier than the report end." });
    }
    if (fromTime !== undefined && toTime - fromTime > 366 * 24 * 60 * 60 * 1000) {
      throw new BadRequestException({ code: "REPORT_RANGE_TOO_LARGE", message: "The report range cannot exceed 366 days." });
    }
    const result = await this.database.transaction((client) =>
      client.query<{
        status: string;
        order_count: string;
        total_amount_irr: string;
      }>(
        `SELECT status, COUNT(*)::text AS order_count,
                COALESCE(SUM(amount_irr_snapshot), 0)::text AS total_amount_irr
         FROM subscription_orders
         WHERE created_at >= COALESCE($1::timestamptz, now() - interval '30 days')
           AND created_at < COALESCE($2::timestamptz, now())
         GROUP BY status
         ORDER BY status`,
        [from ?? null, to ?? null],
      ),
    );
    return result.rows.map((row) => ({
      status: row.status,
      orderCount: Number(row.order_count),
      totalAmountIrr: Number(row.total_amount_irr),
    }));
  }

  /**
   * Finance-only reconciliation for a FULL refund already confirmed in the payment
   * provider's own dashboard. This is not a provider callback and never initiates
   * a refund. Partial refunds are deliberately rejected until their commission
   * allocation policy is specified and implemented.
   */
  async recordVerifiedFullRefund(
    actorUserId: string,
    input: { orderId: string; provider: string; providerRefundId: string; amountIrr: number; reason: string },
  ) {
    const provider = input.provider.trim();
    const refundId = input.providerRefundId.trim();
    const reason = input.reason.trim();
    if (!provider || provider.length > 48 || !refundId || refundId.length > 160 ||
        !reason || reason.length > 500 ||
        !Number.isSafeInteger(input.amountIrr) || input.amountIrr <= 0) {
      throw new BadRequestException({ code: "INVALID_REFUND_RECONCILIATION", message: "Refund provider, reference, reason and positive integer amount are required." });
    }

    try {
      return await this.database.transaction(async (client) => {
      const orderResult = await client.query<{
        id: string; status: string; amount_irr_snapshot: string; currency_snapshot: string;
        payment_provider: string | null; user_id: string;
      }>(
        `SELECT id, status, amount_irr_snapshot, currency_snapshot, payment_provider, user_id
         FROM subscription_orders WHERE id = $1 FOR UPDATE`,
        [input.orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new NotFoundException({ code: "SUBSCRIPTION_ORDER_NOT_FOUND", message: "The subscription order was not found." });

      const priorByReference = await client.query<{
        id: string; order_id: string; amount_irr: string; status: string;
      }>(
        `SELECT id, order_id, amount_irr, status FROM refund_records
         WHERE provider = $1 AND provider_refund_id = $2 FOR UPDATE`,
        [provider, refundId],
      );
      if (priorByReference.rows[0]) {
        const prior = priorByReference.rows[0];
        if (prior.order_id !== order.id || Number(prior.amount_irr) !== input.amountIrr || prior.status !== "verified") {
          throw new ConflictException({ code: "REFUND_REFERENCE_REUSED", message: "This provider refund reference is already bound to another refund." });
        }
        return { orderId: order.id, status: "refunded", duplicate: true };
      }

      if (order.status === "refunded") {
        throw new ConflictException({ code: "ORDER_ALREADY_REFUNDED", message: "This order already has a verified refund." });
      }
      if (order.status !== "paid" || order.currency_snapshot !== "IRR" ||
          Number(order.amount_irr_snapshot) !== input.amountIrr || order.payment_provider !== provider) {
        throw new ConflictException({ code: "REFUND_ORDER_MISMATCH", message: "Only a full refund matching the paid order and its provider can be recorded." });
      }

      const transactionResult = await client.query<{ total_verified_irr: string }>(
        `SELECT COALESCE(SUM(amount_irr), 0)::text AS total_verified_irr
         FROM payment_transactions
         WHERE order_id = $1 AND provider = $2 AND status = 'verified'
           AND signature_verified = true AND verified_at IS NOT NULL`,
        [order.id, provider],
      );
      if (Number(transactionResult.rows[0]?.total_verified_irr ?? 0) !== input.amountIrr) {
        throw new ConflictException({ code: "VERIFIED_PAYMENT_NOT_FOUND", message: "A matching provider-verified payment is required before refund reconciliation." });
      }

      const priorOrderRefund = await client.query<{ id: string }>(
        `SELECT id FROM refund_records WHERE order_id = $1 AND status IN ('pending', 'verified')
         FOR UPDATE`,
        [order.id],
      );
      if (priorOrderRefund.rows[0]) {
        throw new ConflictException({ code: "ORDER_REFUND_ALREADY_RECORDED", message: "A refund record already exists for this order." });
      }

      const insertedRefund = await client.query<{ id: string }>(
        `INSERT INTO refund_records
           (order_id, provider, provider_refund_id, amount_irr, reason, status, verified_at)
         VALUES ($1, $2, $3, $4, $5, 'verified', now())
         RETURNING id`,
        [order.id, provider, refundId, input.amountIrr, reason],
      );

      const creditResult = await client.query<{
        id: string; manager_user_id: string; net_amount_irr: string; available_at: Date;
      }>(
        `SELECT id, manager_user_id, net_amount_irr, available_at
         FROM acquisition_commission_ledger
         WHERE order_id = $1 AND entry_type = 'commission_credit'
         FOR UPDATE`,
        [order.id],
      );
      let reversalEntryId: string | null = null;
      if (creditResult.rows[0]) {
        const credit = creditResult.rows[0];
        const reversal = await client.query<{ id: string }>(
          `INSERT INTO acquisition_commission_ledger
             (manager_user_id, order_id, source_entry_id, entry_type,
              sale_amount_irr, manager_gross_share_irr, withholding_irr,
              net_amount_irr, available_at, note, created_by_user_id)
           VALUES ($1, $2, $3, 'commission_reversal', 0, 0, 0, $4, $5, $6, $7)
           RETURNING id`,
          [credit.manager_user_id, order.id, credit.id, -Number(credit.net_amount_irr),
            credit.available_at, `Full verified refund: ${reason}`.slice(0, 500), actorUserId],
        );
        reversalEntryId = reversal.rows[0]?.id ?? null;
      }

      await client.query(
        `UPDATE subscription_orders SET status = 'refunded', updated_at = now() WHERE id = $1 AND status = 'paid'`,
        [order.id],
      );
      await client.query(
        `UPDATE payment_transactions SET status = 'refunded' WHERE order_id = $1 AND provider = $2 AND status = 'verified'`,
        [order.id, provider],
      );
      await client.query(
        `UPDATE user_entitlements SET revoked_at = COALESCE(revoked_at, now())
         WHERE source_order_id = $1 AND revoked_at IS NULL`,
        [order.id],
      );
      await client.query(
        `INSERT INTO subscription_events(user_id, order_id, event_type, metadata)
         VALUES ($1, $2, 'refund_verified', $3::jsonb)`,
        [order.user_id, order.id, JSON.stringify({
          refundRecordId: insertedRefund.rows[0]?.id,
          provider,
          providerRefundId: refundId,
          amountIrr: input.amountIrr,
          commissionReversalEntryId: reversalEntryId,
          verifiedByFinanceUserId: actorUserId,
        })],
      );
      await client.query(
        `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1, 'subscription.refund.reconciled', 'subscription_order', $2, $3::jsonb)`,
        [actorUserId, order.id, JSON.stringify({
          refundRecordId: insertedRefund.rows[0]?.id,
          provider,
          providerRefundId: refundId,
          amountIrr: input.amountIrr,
          commissionReversalEntryId: reversalEntryId,
          mode: "manual_provider_verified_full_refund",
        })],
      );
      return { orderId: order.id, refundRecordId: insertedRefund.rows[0]?.id, commissionReversed: reversalEntryId !== null, status: "refunded", duplicate: false };
      });
    } catch (error) {
      const databaseError = error as { code?: string; constraint?: string };
      if (databaseError.code === "23505" && databaseError.constraint === "uq_refund_records_provider_reference") {
        throw new ConflictException({
          code: "REFUND_REFERENCE_REUSED",
          message: "This provider refund reference has already been recorded.",
        });
      }
      if (databaseError.code === "23505" && databaseError.constraint === "uq_refund_records_one_active_per_order") {
        throw new ConflictException({
          code: "ORDER_REFUND_ALREADY_RECORDED",
          message: "A refund record already exists for this order.",
        });
      }
      throw error;
    }
  }
}
