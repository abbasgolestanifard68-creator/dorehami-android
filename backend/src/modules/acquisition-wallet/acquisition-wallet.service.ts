import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;
@Injectable()
export class AcquisitionWalletService {
  constructor(private readonly database: DatabaseService) {}

  async getWallet(managerUserId: string) {
    const result = await this.database.transaction((client) =>
      client.query(
        `WITH commissions AS (
           SELECT
             COALESCE(SUM(net_amount_irr) FILTER (WHERE available_at <= now()), 0)::text AS available_ledger_irr,
             COALESCE(SUM(net_amount_irr) FILTER (WHERE available_at > now()), 0)::text AS pending_ledger_irr,
             COALESCE(SUM(manager_gross_share_irr) FILTER (WHERE entry_type = 'commission_credit'), 0)::text AS gross_commission_irr,
             COALESCE(SUM(withholding_irr) FILTER (WHERE entry_type = 'commission_credit'), 0)::text AS withholding_irr
           FROM acquisition_commission_ledger
           WHERE manager_user_id = $1
         ),
         withdrawals AS (
           SELECT
             COALESCE(SUM(amount_irr) FILTER (WHERE status IN ('submitted', 'under_review', 'approved', 'processing')), 0)::text AS reserved_irr,
             COALESCE(SUM(amount_irr) FILTER (WHERE status = 'paid'), 0)::text AS paid_irr
           FROM acquisition_withdrawals
           WHERE manager_user_id = $1
         )
         SELECT commissions.*, withdrawals.*, policy.withdrawals_enabled,
                policy.min_withdrawal_irr, policy.max_withdrawal_irr, policy.settlement_hold_days, policy.daily_limit_irr
         FROM commissions CROSS JOIN withdrawals CROSS JOIN acquisition_wallet_policy policy
         WHERE policy.id = 1`,
        [managerUserId],
      ),
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new NotFoundException({ code: "WALLET_NOT_FOUND", message: "Wallet summary is unavailable." });
    const availableLedgerIrr = Number(row.available_ledger_irr);
    const reservedIrr = Number(row.reserved_irr);
    const pendingLedgerIrr = Number(row.pending_ledger_irr);
    const paidIrr = Number(row.paid_irr);
    return {
      currency: "IRR",
      availableIrr: Math.max(0, availableLedgerIrr - reservedIrr - paidIrr),
      pendingIrr: pendingLedgerIrr,
      reservedIrr,
      paidIrr,
      grossCommissionIrr: Number(row.gross_commission_irr),
      withholdingIrr: Number(row.withholding_irr),
      withdrawalsEnabled: row.withdrawals_enabled === true,
      minimumWithdrawalIrr: row.min_withdrawal_irr === null ? null : Number(row.min_withdrawal_irr),
      maximumWithdrawalIrr: row.max_withdrawal_irr === null ? null : Number(row.max_withdrawal_irr),
      settlementHoldDays: row.settlement_hold_days === null ? null : Number(row.settlement_hold_days),
      dailyLimitIrr: row.daily_limit_irr === null ? null : Number(row.daily_limit_irr),
    };
  }

  async listWithdrawals(managerUserId: string) {
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT withdrawal.id, withdrawal.amount_irr, withdrawal.status,
                withdrawal.bank_transfer_reference, withdrawal.rejection_reason,
                withdrawal.created_at, withdrawal.updated_at, withdrawal.paid_at,
                destination.masked_sheba
         FROM acquisition_withdrawals withdrawal
         JOIN acquisition_payout_destinations destination ON destination.id = withdrawal.payout_destination_id
         WHERE withdrawal.manager_user_id = $1
         ORDER BY withdrawal.created_at DESC
         LIMIT 100`,
        [managerUserId],
      ),
    );
    return result.rows;
  }

  async createWithdrawal(
    managerUserId: string,
    amountIrr: number,
    destinationId: string,
    idempotencyKey: string,
  ) {
    if (!Number.isSafeInteger(amountIrr) || amountIrr <= 0) {
      throw new BadRequestException({ code: "INVALID_WITHDRAWAL_AMOUNT", message: "Withdrawal amount must be a positive integer in IRR." });
    }
    if (!IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException({ code: "INVALID_IDEMPOTENCY_KEY", message: "A 20–128 character idempotency key is required." });
    }

    return this.database.transaction(async (client) => {
      // Serialize all balance-changing requests for this manager.
      const manager = await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [managerUserId]);
      if (!manager.rows[0]) throw new NotFoundException({ code: "WALLET_NOT_FOUND", message: "Wallet not found." });

      const existing = await client.query(
        "SELECT id, amount_irr, payout_destination_id, status FROM acquisition_withdrawals WHERE manager_user_id = $1 AND idempotency_key = $2 FOR UPDATE",
        [managerUserId, idempotencyKey],
      );
      if (existing.rows[0]) {
        const prior = existing.rows[0] as { id: string; amount_irr: string; payout_destination_id: string; status: string };
        if (Number(prior.amount_irr) !== amountIrr || prior.payout_destination_id !== destinationId) {
          throw new ConflictException({ code: "IDEMPOTENCY_KEY_REUSED", message: "This key was already used for a different withdrawal." });
        }
        return { id: prior.id, status: prior.status, duplicate: true };
      }

      const policyResult = await client.query(
        "SELECT withdrawals_enabled, min_withdrawal_irr, max_withdrawal_irr, daily_limit_irr, monthly_limit_irr FROM acquisition_wallet_policy WHERE id = 1 FOR SHARE",
      );
      const policy = policyResult.rows[0] as { withdrawals_enabled: boolean; min_withdrawal_irr: string | null; max_withdrawal_irr: string | null; daily_limit_irr: string | null; monthly_limit_irr: string | null } | undefined;
      if (!policy?.withdrawals_enabled || policy.min_withdrawal_irr === null || policy.max_withdrawal_irr === null) {
        throw new ForbiddenException({ code: "WITHDRAWALS_DISABLED", message: "Wallet withdrawals are not enabled yet." });
      }
      if (amountIrr < Number(policy.min_withdrawal_irr) || amountIrr > Number(policy.max_withdrawal_irr)) {
        throw new BadRequestException({ code: "WITHDRAWAL_AMOUNT_OUT_OF_POLICY", message: "The requested amount is outside the configured withdrawal limits." });
      }

      const periodUsage = await client.query(
        `SELECT
           COALESCE(SUM(amount_irr) FILTER (
             WHERE created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran')
               AND status IN ('submitted', 'under_review', 'approved', 'processing', 'paid')
           ), 0)::text AS daily_used_irr,
           COALESCE(SUM(amount_irr) FILTER (
             WHERE created_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran')
               AND status IN ('submitted', 'under_review', 'approved', 'processing', 'paid')
           ), 0)::text AS monthly_used_irr
         FROM acquisition_withdrawals
         WHERE manager_user_id = $1`,
        [managerUserId],
      );
      const usage = periodUsage.rows[0] as { daily_used_irr: string; monthly_used_irr: string };
      if (Number(usage.daily_used_irr) + amountIrr > Number(policy.daily_limit_irr) ||
          Number(usage.monthly_used_irr) + amountIrr > Number(policy.monthly_limit_irr)) {
        throw new ConflictException({ code: "WITHDRAWAL_PERIOD_LIMIT_EXCEEDED", message: "The daily or monthly withdrawal limit would be exceeded." });
      }

      const destination = await client.query(
        `SELECT id FROM acquisition_payout_destinations
         WHERE id = $1 AND manager_user_id = $2 AND is_verified = true AND disabled_at IS NULL
         FOR UPDATE`,
        [destinationId, managerUserId],
      );
      if (!destination.rows[0]) {
        throw new ForbiddenException({ code: "PAYOUT_DESTINATION_NOT_VERIFIED", message: "A verified active payout destination is required." });
      }

      const balance = await client.query(
        `SELECT
           COALESCE((SELECT SUM(net_amount_irr) FROM acquisition_commission_ledger
                     WHERE manager_user_id = $1 AND available_at <= now()), 0)::text AS ledger_irr,
           COALESCE((SELECT SUM(amount_irr) FROM acquisition_withdrawals
                     WHERE manager_user_id = $1
                       AND status IN ('submitted', 'under_review', 'approved', 'processing', 'paid')), 0)::text AS committed_irr`,
        [managerUserId],
      );
      const row = balance.rows[0] as { ledger_irr: string; committed_irr: string };
      const availableIrr = Number(row.ledger_irr) - Number(row.committed_irr);
      if (amountIrr > availableIrr) {
        throw new ConflictException({
          code: "INSUFFICIENT_AVAILABLE_BALANCE",
          message: "The requested amount exceeds the available wallet balance.",
        });
      }

      const inserted = await client.query(
        `INSERT INTO acquisition_withdrawals
           (manager_user_id, payout_destination_id, amount_irr, idempotency_key, requested_by_user_id)
         VALUES ($1, $2, $3, $4, $1)
         RETURNING id, amount_irr, status, created_at`,
        [managerUserId, destinationId, amountIrr, idempotencyKey],
      );
      const withdrawal = inserted.rows[0] as { id: string; amount_irr: string; status: string; created_at: Date };
      await client.query(
        `INSERT INTO acquisition_withdrawal_events
           (withdrawal_id, actor_user_id, from_status, to_status, note)
         VALUES ($1, $2, NULL, 'submitted', 'Manager submitted a withdrawal request')`,
        [withdrawal.id, managerUserId],
      );
      await client.query(
        `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1, 'acquisition.wallet.withdrawal.submitted', 'acquisition_withdrawal', $2, $3::jsonb)`,
        [managerUserId, withdrawal.id, JSON.stringify({ amountIrr })],
      );
      return { id: withdrawal.id, amountIrr: Number(withdrawal.amount_irr), status: withdrawal.status, duplicate: false };
    });
  }

  async cancelWithdrawal(managerUserId: string, withdrawalId: string) {
    return this.database.transaction(async (client) => {
      await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [managerUserId]);
      const result = await client.query(
        "SELECT id, status FROM acquisition_withdrawals WHERE id = $1 AND manager_user_id = $2 FOR UPDATE",
        [withdrawalId, managerUserId],
      );
      const withdrawal = result.rows[0] as { id: string; status: string } | undefined;
      if (!withdrawal) throw new NotFoundException({ code: "WITHDRAWAL_NOT_FOUND", message: "Withdrawal not found." });
      if (withdrawal.status !== "submitted") {
        throw new ConflictException({ code: "WITHDRAWAL_CANNOT_BE_CANCELLED", message: "Only a newly submitted withdrawal can be cancelled." });
      }
      await client.query(
        "UPDATE acquisition_withdrawals SET status = 'cancelled', updated_at = now() WHERE id = $1",
        [withdrawalId],
      );
      await client.query(
        "INSERT INTO acquisition_withdrawal_events(withdrawal_id, actor_user_id, from_status, to_status) VALUES ($1, $2, 'submitted', 'cancelled')",
        [withdrawalId, managerUserId],
      );
      return { id: withdrawalId, status: "cancelled" };
    });
  }

  async listFinanceQueue() {
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT withdrawal.id, withdrawal.manager_user_id, withdrawal.amount_irr,
                withdrawal.status, withdrawal.created_at, destination.masked_sheba,
                destination.holder_name
         FROM acquisition_withdrawals withdrawal
         JOIN acquisition_payout_destinations destination ON destination.id = withdrawal.payout_destination_id
         WHERE withdrawal.status IN ('submitted', 'under_review', 'approved', 'processing')
         ORDER BY withdrawal.created_at ASC
         LIMIT 200`,
      ),
    );
    return result.rows;
  }

  async reviewWithdrawal(actorUserId: string, withdrawalId: string, decision: "approved" | "rejected", reason?: string) {
    if (decision === "rejected" && !reason?.trim()) {
      throw new BadRequestException({ code: "REJECTION_REASON_REQUIRED", message: "A reason is required when rejecting a withdrawal." });
    }
    return this.database.transaction(async (client) => {
      const result = await client.query(
        "SELECT id, manager_user_id, payout_destination_id, status FROM acquisition_withdrawals WHERE id = $1 FOR UPDATE",
        [withdrawalId],
      );
      const row = result.rows[0] as { id: string; manager_user_id: string; payout_destination_id: string; status: string } | undefined;
      if (!row) throw new NotFoundException({ code: "WITHDRAWAL_NOT_FOUND", message: "Withdrawal not found." });
      if (row.manager_user_id === actorUserId) throw new ForbiddenException({ code: "SELF_REVIEW_FORBIDDEN", message: "A manager cannot review their own withdrawal." });
      if (decision === "approved") {
        const destination = await client.query(
          "SELECT id FROM acquisition_payout_destinations WHERE id = $1 AND manager_user_id = $2 AND is_verified = true AND disabled_at IS NULL FOR UPDATE",
          [row.payout_destination_id, row.manager_user_id],
        );
        if (!destination.rows[0]) {
          throw new ConflictException({ code: "PAYOUT_DESTINATION_NOT_VERIFIED", message: "The bank destination must be verified and active before approving this withdrawal." });
        }
      }
      if (!["submitted", "under_review"].includes(row.status)) {
        throw new ConflictException({ code: "WITHDRAWAL_NOT_REVIEWABLE", message: "This withdrawal is no longer awaiting review." });
      }
      await client.query(
        `UPDATE acquisition_withdrawals
         SET status = $2, reviewed_by_user_id = $3, reviewed_at = now(),
             rejection_reason = $4, updated_at = now()
         WHERE id = $1`,
        [withdrawalId, decision, actorUserId, decision === "rejected" ? reason!.trim().slice(0, 500) : null],
      );
      await client.query(
        `INSERT INTO acquisition_withdrawal_events
           (withdrawal_id, actor_user_id, from_status, to_status, note)
         VALUES ($1, $2, $3, $4, $5)`,
        [withdrawalId, actorUserId, row.status, decision, decision === "rejected" ? reason!.trim().slice(0, 500) : null],
      );
      return { id: withdrawalId, status: decision };
    });
  }

  async markWithdrawalPaid(actorUserId: string, withdrawalId: string, transferReference: string) {
    const reference = transferReference.trim();
    if (!reference || reference.length > 160) {
      throw new BadRequestException({ code: "TRANSFER_REFERENCE_REQUIRED", message: "A valid bank transfer reference is required." });
    }
    return this.database.transaction(async (client) => {
      const result = await client.query(
        "SELECT id, manager_user_id, status, reviewed_by_user_id FROM acquisition_withdrawals WHERE id = $1 FOR UPDATE",
        [withdrawalId],
      );
      const row = result.rows[0] as { id: string; manager_user_id: string; status: string; reviewed_by_user_id: string | null } | undefined;
      if (!row) throw new NotFoundException({ code: "WITHDRAWAL_NOT_FOUND", message: "Withdrawal not found." });
      if (row.manager_user_id === actorUserId || row.reviewed_by_user_id === actorUserId) {
        throw new ForbiddenException({ code: "PAYOUT_SEPARATION_OF_DUTIES", message: "The requester and reviewer cannot execute this payout." });
      }
      if (row.status !== "approved" && row.status !== "processing") {
        throw new ConflictException({ code: "WITHDRAWAL_NOT_APPROVED", message: "Only an approved withdrawal can be marked paid." });
      }
      await client.query(
        `UPDATE acquisition_withdrawals
         SET status = 'paid', paid_by_user_id = $2, bank_transfer_reference = $3,
             paid_at = now(), updated_at = now()
         WHERE id = $1`,
        [withdrawalId, actorUserId, reference],
      );
      await client.query(
        `INSERT INTO acquisition_withdrawal_events
           (withdrawal_id, actor_user_id, from_status, to_status, bank_transfer_reference)
         VALUES ($1, $2, $3, 'paid', $4)`,
        [withdrawalId, actorUserId, row.status, reference],
      );
      await client.query(
        `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1, 'acquisition.wallet.withdrawal.paid', 'acquisition_withdrawal', $2, $3::jsonb)`,
        [actorUserId, withdrawalId, JSON.stringify({ transferReference: reference })],
      );
      return { id: withdrawalId, status: "paid", bankTransferReference: reference };
    });
  }
}
