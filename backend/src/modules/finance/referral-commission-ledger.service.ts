import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import { calculateReferralCommission } from "./commission-calculator";

type OrderRow = {
  id: string;
  status: string;
  amount_minor: string;
  commission_base_amount_minor: string;
  currency_code: string;
  acquisition_link_id: string | null;
  manager_user_id: string | null;
};

type PaymentRow = {
  id: string;
  amount_minor: string;
  currency_code: string;
  status: string;
  verified_at: Date | string | null;
};

type LedgerRow = {
  id: string;
};

@Injectable()
export class ReferralCommissionLedgerService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Records a sale ledger row only after the order and its payment transaction
   * are confirmed in PostgreSQL. The order row lock serializes duplicate calls.
   * This method does not receive payment authority; a payment provider adapter
   * must verify the provider response before marking the transaction confirmed.
   */
  async recordConfirmedSale(orderId: string, paymentTransactionId: string) {
    return this.db.transaction(async (client) => {
      const orderResult = await client.query<OrderRow>(
        `SELECT
           o.id,
           o.status,
           o.amount_minor::text AS amount_minor,
           o.commission_base_amount_minor::text AS commission_base_amount_minor,
           o.currency_code,
           o.acquisition_link_id,
           l.manager_user_id
         FROM subscription_orders o
         LEFT JOIN acquisition_links l ON l.id = o.acquisition_link_id
         WHERE o.id = $1
         FOR UPDATE OF o`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new NotFoundException({ code: "SUBSCRIPTION_ORDER_NOT_FOUND" });

      const existingResult = await client.query<LedgerRow>(
        `SELECT id
         FROM referral_commission_ledger
         WHERE order_id = $1 AND event_type = 'sale'
         LIMIT 1`,
        [orderId],
      );
      if (existingResult.rows[0]) {
        return { recorded: false, ledgerEntryId: existingResult.rows[0].id };
      }

      if (order.status !== "paid") {
        throw new ConflictException({ code: "ORDER_NOT_CONFIRMED_PAID" });
      }

      const paymentResult = await client.query<PaymentRow>(
        `SELECT
           id,
           amount_minor::text AS amount_minor,
           currency_code,
           status,
           verified_at
         FROM payment_transactions
         WHERE id = $1 AND order_id = $2
         FOR UPDATE`,
        [paymentTransactionId, orderId],
      );
      const payment = paymentResult.rows[0];
      if (!payment || payment.status !== "confirmed" || !payment.verified_at) {
        throw new ConflictException({ code: "PAYMENT_NOT_SERVER_CONFIRMED" });
      }

      if (
        BigInt(payment.amount_minor) !== BigInt(order.amount_minor) ||
        payment.currency_code !== order.currency_code
      ) {
        throw new ConflictException({ code: "PAYMENT_ORDER_AMOUNT_MISMATCH" });
      }

      const eligibleBaseAmountMinor = BigInt(order.commission_base_amount_minor);
      if (eligibleBaseAmountMinor < 0n || eligibleBaseAmountMinor > BigInt(order.amount_minor)) {
        throw new ConflictException({ code: "INVALID_COMMISSION_BASE" });
      }

      const commission = calculateReferralCommission({
        eligibleBaseAmountMinor,
        hasValidManagerAttribution: Boolean(order.manager_user_id && order.acquisition_link_id),
      });
      const sourceEventKey = "sale:" + orderId;

      const inserted = await client.query<LedgerRow>(
        `INSERT INTO referral_commission_ledger (
           order_id,
           manager_user_id,
           acquisition_link_id,
           event_type,
           source_event_key,
           eligible_base_amount_minor,
           currency_code,
           manager_share_rate_bps,
           manager_gross_share_minor,
           dorehami_gross_share_minor,
           manager_tax_rate_bps,
           manager_tax_amount_minor,
           manager_net_amount_minor
         )
         VALUES (
           $1, $2, $3, 'sale', $4, $5, $6, $7, $8, $9, $10, $11, $12
         )
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          order.id,
          order.manager_user_id,
          order.acquisition_link_id,
          sourceEventKey,
          commission.eligibleBaseAmountMinor.toString(),
          order.currency_code,
          commission.managerShareRateBps,
          commission.managerGrossShareMinor.toString(),
          commission.dorehamiGrossShareMinor.toString(),
          commission.managerDeductionRateBps,
          commission.managerDeductionAmountMinor.toString(),
          commission.managerNetAmountMinor.toString(),
        ],
      );

      let ledgerEntryId = inserted.rows[0]?.id;
      if (!ledgerEntryId) {
        const duplicate = await client.query<LedgerRow>(
          `SELECT id
           FROM referral_commission_ledger
           WHERE order_id = $1 AND event_type = 'sale'
           LIMIT 1`,
          [orderId],
        );
        ledgerEntryId = duplicate.rows[0]?.id;
      }
      if (!ledgerEntryId) {
        throw new ConflictException({ code: "SALE_LEDGER_ENTRY_NOT_CREATED" });
      }

      if (inserted.rows[0]) {
        await client.query(
          `INSERT INTO audit_logs (action, target_type, target_id, metadata)
           VALUES ($1, $2, $3, $4::jsonb)`,
          [
            "finance.referral.sale_ledger.recorded",
            "subscription_order",
            orderId,
            JSON.stringify({
              ledgerEntryId,
              paymentTransactionId,
              managerUserId: order.manager_user_id,
              acquisitionLinkId: order.acquisition_link_id,
            }),
          ],
        );
      }

      return { recorded: Boolean(inserted.rows[0]), ledgerEntryId };
    });
  }
  /**
   * Records a confirmed refund as a new negative ledger event. The order lock
   * serializes partial refunds; cumulative eligible-base reversal is calculated
   * from the cumulative refunded gross amount to eliminate rounding drift.
   * The original sale row is never updated or deleted.
   */
  async recordConfirmedRefund(refundId: string) {
    return this.db.transaction(async (client) => {
      // Read the order reference without locking the refund. All finance
      // mutation paths lock order -> payment/refund to keep one lock order.
      const refundReference = await client.query<{ order_id: string }>(
        "SELECT order_id FROM payment_refunds WHERE id = $1",
        [refundId],
      );
      const refundOrderId = refundReference.rows[0]?.order_id;
      if (!refundOrderId) throw new NotFoundException({ code: "PAYMENT_REFUND_NOT_FOUND" });

      const orderResult = await client.query<{
        id: string;
        amount_minor: string;
        commission_base_amount_minor: string;
        currency_code: string;
      }>(
        `SELECT
           id,
           amount_minor::text AS amount_minor,
           commission_base_amount_minor::text AS commission_base_amount_minor,
           currency_code
         FROM subscription_orders
         WHERE id = $1
         FOR UPDATE`,
        [refundOrderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new NotFoundException({ code: "SUBSCRIPTION_ORDER_NOT_FOUND" });

      const refundResult = await client.query<{
        id: string;
        order_id: string;
        payment_transaction_id: string;
        amount_minor: string;
        currency_code: string;
        status: string;
        confirmed_at: Date | string | null;
      }>(
        `SELECT
           r.id,
           r.order_id,
           r.payment_transaction_id,
           r.amount_minor::text AS amount_minor,
           r.currency_code,
           r.status,
           r.confirmed_at
         FROM payment_refunds r
         WHERE r.id = $1 AND r.order_id = $2
         FOR UPDATE`,
        [refundId, refundOrderId],
      );
      const refund = refundResult.rows[0];
      if (!refund) throw new NotFoundException({ code: "PAYMENT_REFUND_NOT_FOUND" });

      const duplicate = await client.query<LedgerRow>(
        `SELECT id
         FROM referral_commission_ledger
         WHERE refund_id = $1
         LIMIT 1`,
        [refundId],
      );
      if (duplicate.rows[0]) {
        return { recorded: false, ledgerEntryId: duplicate.rows[0].id };
      }

      if (refund.status !== "confirmed" || !refund.confirmed_at) {
        throw new ConflictException({ code: "REFUND_NOT_SERVER_CONFIRMED" });
      }

      const paymentResult = await client.query<PaymentRow>(
        `SELECT
           id,
           amount_minor::text AS amount_minor,
           currency_code,
           status,
           verified_at
         FROM payment_transactions
         WHERE id = $1 AND order_id = $2
         FOR UPDATE`,
        [refund.payment_transaction_id, refund.order_id],
      );
      const payment = paymentResult.rows[0];
      if (!payment || payment.status !== "confirmed" || !payment.verified_at) {
        throw new ConflictException({ code: "REFUND_PAYMENT_NOT_SERVER_CONFIRMED" });
      }

      const orderAmount = BigInt(order.amount_minor);
      const paymentAmount = BigInt(payment.amount_minor);
      const refundAmount = BigInt(refund.amount_minor);
      const eligibleBase = BigInt(order.commission_base_amount_minor);

      if (
        paymentAmount !== orderAmount ||
        payment.currency_code !== order.currency_code ||
        refund.currency_code !== order.currency_code
      ) {
        throw new ConflictException({ code: "REFUND_PAYMENT_ORDER_MISMATCH" });
      }
      if (
        orderAmount <= 0n ||
        eligibleBase < 0n ||
        eligibleBase > orderAmount ||
        refundAmount <= 0n
      ) {
        throw new ConflictException({ code: "INVALID_REFUND_AMOUNT_OR_COMMISSION_BASE" });
      }

      const saleResult = await client.query<{
        id: string;
        manager_user_id: string | null;
        acquisition_link_id: string | null;
        manager_share_rate_bps: number;
        manager_tax_rate_bps: number;
      }>(
        `SELECT
           id,
           manager_user_id,
           acquisition_link_id,
           manager_share_rate_bps,
           manager_tax_rate_bps
         FROM referral_commission_ledger
         WHERE order_id = $1 AND event_type = 'sale'
         LIMIT 1`,
        [refund.order_id],
      );
      const sale = saleResult.rows[0];
      if (!sale) {
        throw new ConflictException({ code: "ORIGINAL_SALE_LEDGER_ENTRY_NOT_FOUND" });
      }

      const refundTotalsResult = await client.query<{
        prior_refunded_amount_minor: string;
        total_refunded_amount_minor: string;
      }>(
        `SELECT
           COALESCE(
             SUM(amount_minor) FILTER (
               WHERE confirmed_at < $2::timestamptz
                  OR (confirmed_at = $2::timestamptz AND id < $3::uuid)
             ),
             0
           )::text AS prior_refunded_amount_minor,
           COALESCE(SUM(amount_minor), 0)::text AS total_refunded_amount_minor
         FROM payment_refunds
         WHERE order_id = $1 AND status = 'confirmed'`,
        [refund.order_id, refund.confirmed_at, refund.id],
      );
      const priorRefundedTotal = BigInt(refundTotalsResult.rows[0]?.prior_refunded_amount_minor ?? "0");
      const refundedTotal = BigInt(refundTotalsResult.rows[0]?.total_refunded_amount_minor ?? "0");
      if (
        priorRefundedTotal < 0n ||
        priorRefundedTotal + refundAmount > refundedTotal ||
        refundedTotal > orderAmount
      ) {
        throw new ConflictException({ code: "REFUND_TOTAL_EXCEEDS_CONFIRMED_PAYMENT" });
      }

      // The allocation order is deterministic by provider confirmation time
      // and refund UUID, not by worker execution order. This makes the sum of
      // all partial reversals exactly equal one full reversal after rounding.
      const cumulativeEligibleReversal =
        (eligibleBase * (priorRefundedTotal + refundAmount)) / orderAmount;
      const previousEligibleReversal = (eligibleBase * priorRefundedTotal) / orderAmount;
      const currentEligibleReversal =
        cumulativeEligibleReversal - previousEligibleReversal;

      const commission = calculateReferralCommission({
        eligibleBaseAmountMinor: -currentEligibleReversal,
        hasValidManagerAttribution: Boolean(sale.manager_user_id && sale.acquisition_link_id),
        managerShareRateBps: sale.manager_share_rate_bps,
        managerDeductionRateBps: sale.manager_tax_rate_bps,
      });

      const inserted = await client.query<LedgerRow>(
        `INSERT INTO referral_commission_ledger (
           order_id,
           refund_id,
           manager_user_id,
           acquisition_link_id,
           event_type,
           source_event_key,
           eligible_base_amount_minor,
           currency_code,
           manager_share_rate_bps,
           manager_gross_share_minor,
           dorehami_gross_share_minor,
           manager_tax_rate_bps,
           manager_tax_amount_minor,
           manager_net_amount_minor
         )
         VALUES (
           $1, $2, $3, $4, 'refund', $5, $6, $7, $8, $9, $10, $11, $12, $13
         )
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          refund.order_id,
          refund.id,
          sale.manager_user_id,
          sale.acquisition_link_id,
          "refund:" + refund.id,
          commission.eligibleBaseAmountMinor.toString(),
          refund.currency_code,
          commission.managerShareRateBps,
          commission.managerGrossShareMinor.toString(),
          commission.dorehamiGrossShareMinor.toString(),
          commission.managerDeductionRateBps,
          commission.managerDeductionAmountMinor.toString(),
          commission.managerNetAmountMinor.toString(),
        ],
      );

      let ledgerEntryId = inserted.rows[0]?.id;
      if (!ledgerEntryId) {
        const existing = await client.query<LedgerRow>(
          "SELECT id FROM referral_commission_ledger WHERE refund_id = $1 LIMIT 1",
          [refund.id],
        );
        ledgerEntryId = existing.rows[0]?.id;
      }
      if (!ledgerEntryId) {
        throw new ConflictException({ code: "REFUND_LEDGER_ENTRY_NOT_CREATED" });
      }

      if (inserted.rows[0]) {
        await client.query(
          `UPDATE subscription_orders
           SET status = CASE
             WHEN $2::bigint = $3::bigint THEN 'refunded'
             ELSE 'partially_refunded'
           END
           WHERE id = $1`,
          [order.id, refundedTotal.toString(), orderAmount.toString()],
        );
        await client.query(
          `INSERT INTO audit_logs (action, target_type, target_id, metadata)
           VALUES ($1, $2, $3, $4::jsonb)`,
          [
            "finance.referral.refund_ledger.recorded",
            "payment_refund",
            refund.id,
            JSON.stringify({
              ledgerEntryId,
              orderId: refund.order_id,
              refundedTotalAmountMinor: refundedTotal.toString(),
              eligibleBaseReversalMinor: currentEligibleReversal.toString(),
              managerUserId: sale.manager_user_id,
            }),
          ],
        );
      }

      return { recorded: Boolean(inserted.rows[0]), ledgerEntryId };
    });
  }

}
