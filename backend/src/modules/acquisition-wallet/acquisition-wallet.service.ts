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

  async getPolicy() {
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT withdrawals_enabled, min_withdrawal_irr, max_withdrawal_irr,
                daily_limit_irr, monthly_limit_irr, settlement_hold_days, updated_at
         FROM acquisition_wallet_policy
         WHERE id = 1`,
      ),
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new NotFoundException({ code: "WALLET_POLICY_NOT_FOUND", message: "Wallet policy is unavailable." });
    return {
      withdrawalsEnabled: row.withdrawals_enabled === true,
      minimumWithdrawalIrr: row.min_withdrawal_irr === null ? null : Number(row.min_withdrawal_irr),
      maximumWithdrawalIrr: row.max_withdrawal_irr === null ? null : Number(row.max_withdrawal_irr),
      dailyLimitIrr: row.daily_limit_irr === null ? null : Number(row.daily_limit_irr),
      monthlyLimitIrr: row.monthly_limit_irr === null ? null : Number(row.monthly_limit_irr),
      settlementHoldDays: row.settlement_hold_days === null ? null : Number(row.settlement_hold_days),
      updatedAt: row.updated_at,
    };
  }

  async updatePolicy(
    actorUserId: string,
    policyInput: { minimumWithdrawalIrr: number; maximumWithdrawalIrr: number; monthlyLimitIrr: number; settlementHoldDays: number },
  ) {
    const values = [
      policyInput.minimumWithdrawalIrr,
      policyInput.maximumWithdrawalIrr,
      policyInput.monthlyLimitIrr,
      policyInput.settlementHoldDays,
    ];
    if (!values.every(Number.isSafeInteger) ||
        policyInput.minimumWithdrawalIrr <= 0 ||
        policyInput.maximumWithdrawalIrr <= 0 ||
        policyInput.monthlyLimitIrr <= 0 ||
        policyInput.settlementHoldDays < 0 ||
        policyInput.settlementHoldDays > 90) {
      throw new BadRequestException({ code: "INVALID_WALLET_POLICY", message: "Wallet policy values are outside the allowed range." });
    }
    if (policyInput.minimumWithdrawalIrr > policyInput.maximumWithdrawalIrr ||
        policyInput.monthlyLimitIrr < policyInput.maximumWithdrawalIrr) {
      throw new BadRequestException({ code: "INCONSISTENT_WALLET_POLICY", message: "Minimum must not exceed maximum, and monthly limit must cover at least one maximum withdrawal." });
    }

    return this.database.transaction(async (client) => {
      const current = await client.query(
        "SELECT daily_limit_irr, withdrawals_enabled FROM acquisition_wallet_policy WHERE id = 1 FOR UPDATE",
      );
      const row = current.rows[0] as { daily_limit_irr: string | null; withdrawals_enabled: boolean } | undefined;
      if (!row) throw new NotFoundException({ code: "WALLET_POLICY_NOT_FOUND", message: "Wallet policy is unavailable." });
      const dailyLimitIrr = row.daily_limit_irr === null ? 0 : Number(row.daily_limit_irr);
      if (dailyLimitIrr <= 0 || policyInput.maximumWithdrawalIrr > dailyLimitIrr) {
        throw new BadRequestException({ code: "MAXIMUM_EXCEEDS_DAILY_LIMIT", message: "Maximum withdrawal cannot exceed the fixed daily ceiling." });
      }
      const updated = await client.query(
        `UPDATE acquisition_wallet_policy
         SET min_withdrawal_irr = $1,
             max_withdrawal_irr = $2,
             monthly_limit_irr = $3,
             settlement_hold_days = $4,
             updated_by_user_id = $5,
             updated_at = now()
         WHERE id = 1
         RETURNING withdrawals_enabled, min_withdrawal_irr, max_withdrawal_irr,
                   daily_limit_irr, monthly_limit_irr, settlement_hold_days, updated_at`,
        [
          policyInput.minimumWithdrawalIrr,
          policyInput.maximumWithdrawalIrr,
          policyInput.monthlyLimitIrr,
          policyInput.settlementHoldDays,
          actorUserId,
        ],
      );
      await client.query(
        `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1, 'acquisition.wallet.policy.updated', 'acquisition_wallet_policy', '1', $2::jsonb)`,
        [actorUserId, JSON.stringify({
          minimumWithdrawalIrr: policyInput.minimumWithdrawalIrr,
          maximumWithdrawalIrr: policyInput.maximumWithdrawalIrr,
          monthlyLimitIrr: policyInput.monthlyLimitIrr,
          settlementHoldDays: policyInput.settlementHoldDays,
          dailyLimitIrr,
          withdrawalsEnabled: row.withdrawals_enabled,
        })],
      );
      const saved = updated.rows[0] as Record<string, unknown>;
      return {
        withdrawalsEnabled: saved.withdrawals_enabled === true,
        minimumWithdrawalIrr: Number(saved.min_withdrawal_irr),
        maximumWithdrawalIrr: Number(saved.max_withdrawal_irr),
        dailyLimitIrr: Number(saved.daily_limit_irr),
        monthlyLimitIrr: Number(saved.monthly_limit_irr),
        settlementHoldDays: Number(saved.settlement_hold_days),
        updatedAt: saved.updated_at,
      };
    });
  }


  async setWithdrawalsEnabled(actorUserId: string, enabled: boolean, bankVerificationProcedureConfirmed: boolean) {
    return this.database.transaction(async (client) => {
      const current = await client.query(
        `SELECT withdrawals_enabled, min_withdrawal_irr, max_withdrawal_irr,
                daily_limit_irr, monthly_limit_irr, settlement_hold_days
         FROM acquisition_wallet_policy WHERE id = 1 FOR UPDATE`,
      );
      const policy = current.rows[0] as {
        withdrawals_enabled: boolean; min_withdrawal_irr: string | null;
        max_withdrawal_irr: string | null; daily_limit_irr: string | null;
        monthly_limit_irr: string | null; settlement_hold_days: number | null;
      } | undefined;
      if (!policy) throw new NotFoundException({ code: "WALLET_POLICY_NOT_FOUND", message: "Wallet policy is unavailable." });
      if (enabled) {
        if (policy.min_withdrawal_irr === null || policy.max_withdrawal_irr === null ||
            policy.daily_limit_irr === null || policy.monthly_limit_irr === null ||
            policy.settlement_hold_days === null) {
          throw new ConflictException({ code: "WALLET_POLICY_INCOMPLETE", message: "Complete every withdrawal limit and settlement hold before activation." });
        }
        const minimum = Number(policy.min_withdrawal_irr);
        const maximum = Number(policy.max_withdrawal_irr);
        const daily = Number(policy.daily_limit_irr);
        const monthly = Number(policy.monthly_limit_irr);
        if (minimum <= 0 || maximum < minimum || maximum > daily || monthly < maximum ||
            daily !== 2000000000 || policy.settlement_hold_days < 0 || policy.settlement_hold_days > 90) {
          throw new ConflictException({ code: "WALLET_POLICY_INVALID", message: "The saved policy does not satisfy the approved withdrawal limits." });
        }
        if (!bankVerificationProcedureConfirmed) {
          throw new ConflictException({ code: "BANK_VERIFICATION_CONFIRMATION_REQUIRED", message: "Confirm that the manual Sheba verification procedure is in place." });
        }
      }
      const updated = await client.query(
        `UPDATE acquisition_wallet_policy
         SET withdrawals_enabled = $1, updated_by_user_id = $2, updated_at = now()
         WHERE id = 1
         RETURNING withdrawals_enabled, min_withdrawal_irr, max_withdrawal_irr,
                   daily_limit_irr, monthly_limit_irr, settlement_hold_days, updated_at`,
        [enabled, actorUserId],
      );
      await client.query(
        `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1, $2, 'acquisition_wallet_policy', '1', $3::jsonb)`,
        [actorUserId, enabled ? "acquisition.wallet.withdrawals.enabled" : "acquisition.wallet.withdrawals.disabled",
          JSON.stringify({ enabled, bankVerificationProcedureConfirmed: enabled && bankVerificationProcedureConfirmed,
            dailyLimitIrr: Number(policy.daily_limit_irr ?? 0) })],
      );
      const saved = updated.rows[0] as Record<string, unknown>;
      return {
        withdrawalsEnabled: saved.withdrawals_enabled === true,
        minimumWithdrawalIrr: saved.min_withdrawal_irr === null ? null : Number(saved.min_withdrawal_irr),
        maximumWithdrawalIrr: saved.max_withdrawal_irr === null ? null : Number(saved.max_withdrawal_irr),
        dailyLimitIrr: saved.daily_limit_irr === null ? null : Number(saved.daily_limit_irr),
        monthlyLimitIrr: saved.monthly_limit_irr === null ? null : Number(saved.monthly_limit_irr),
        settlementHoldDays: saved.settlement_hold_days === null ? null : Number(saved.settlement_hold_days),
        updatedAt: saved.updated_at,
      };
    });
  }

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
    const netPositionIrr = availableLedgerIrr - reservedIrr - paidIrr;
    return {
      currency: "IRR",
      availableIrr: Math.max(0, netPositionIrr),
      recoveryDueIrr: Math.max(0, -netPositionIrr),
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
      await client.query(
        `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1, 'acquisition.wallet.withdrawal.cancelled', 'acquisition_withdrawal', $2, $3::jsonb)`,
        [managerUserId, withdrawalId, JSON.stringify({ fromStatus: "submitted", toStatus: "cancelled" })],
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
      await client.query(
        `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1, $2, 'acquisition_withdrawal', $3, $4::jsonb)`,
        [actorUserId, decision === "approved" ? "acquisition.wallet.withdrawal.approved" : "acquisition.wallet.withdrawal.rejected",
          withdrawalId, JSON.stringify({ fromStatus: row.status, toStatus: decision,
            rejectionReason: decision === "rejected" ? reason!.trim().slice(0, 500) : null })],
      );
      return { id: withdrawalId, status: decision };
    });
  }

  async markWithdrawalPaid(actorUserId: string, withdrawalId: string, transferReference: string) {
    const reference = transferReference.trim();
    if (!reference || reference.length > 160) {
      throw new BadRequestException({ code: "TRANSFER_REFERENCE_REQUIRED", message: "A valid bank transfer reference is required." });
    }
    try {
      return await this.database.transaction(async (client) => {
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
    } catch (error) {
      const databaseError = error as { code?: string; constraint?: string };
      if (databaseError.code === "23505" && databaseError.constraint === "uq_acquisition_withdrawal_bank_transfer_reference") {
        throw new ConflictException({ code: "BANK_TRANSFER_REFERENCE_ALREADY_USED", message: "This bank transfer reference has already been recorded for another withdrawal." });
      }
      throw error;
    }
  }
}
