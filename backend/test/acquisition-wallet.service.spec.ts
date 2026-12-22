import { test } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { AcquisitionWalletService } from "../src/modules/acquisition-wallet/acquisition-wallet.service";
import type { DatabaseService } from "../src/modules/database/database.service";

function fakeDatabase(
  handler: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>,
): DatabaseService {
  return {
    transaction: async <T>(work: (client: unknown) => Promise<T>) => work({ query: handler }),
  } as unknown as DatabaseService;
}

const manager = "00000000-0000-4000-8000-000000000001";
const destination = "00000000-0000-4000-8000-000000000002";
const withdrawal = "00000000-0000-4000-8000-000000000003";

test("wallet summary separates available, pending, reserved and paid amounts", async () => {
  const database = fakeDatabase(async (sql) => {
    assert.match(sql, /available_at/);
    return { rows: [{
      available_ledger_irr: "900000",
      pending_ledger_irr: "100000",
      gross_commission_irr: "1000000",
      withholding_irr: "100000",
      reserved_irr: "200000",
      paid_irr: "100000",
      withdrawals_enabled: false,
      min_withdrawal_irr: null,
      max_withdrawal_irr: null,
      settlement_hold_days: null,
      daily_limit_irr: "2000000000",
    }] };
  });
  const service = new AcquisitionWalletService(database);
  assert.deepEqual(await service.getWallet(manager), {
    currency: "IRR",
    availableIrr: 600000,
    recoveryDueIrr: 0,
    pendingIrr: 100000,
    reservedIrr: 200000,
    paidIrr: 100000,
    grossCommissionIrr: 1000000,
    withholdingIrr: 100000,
    withdrawalsEnabled: false,
    minimumWithdrawalIrr: null,
    maximumWithdrawalIrr: null,
    settlementHoldDays: null,
    dailyLimitIrr: 2000000000,
  });
});

test("wallet summary exposes commission recovery debt after a refund follows an earlier payout", async () => {
  const database = fakeDatabase(async (sql) => {
    assert.match(sql, /available_at/);
    return { rows: [{
      available_ledger_irr: "-500",
      pending_ledger_irr: "0",
      gross_commission_irr: "500000",
      withholding_irr: "50000",
      reserved_irr: "100",
      paid_irr: "200",
      withdrawals_enabled: false,
      min_withdrawal_irr: null,
      max_withdrawal_irr: null,
      settlement_hold_days: null,
      daily_limit_irr: "2000000000",
    }] };
  });
  const service = new AcquisitionWalletService(database);
  const wallet = await service.getWallet(manager);
  assert.equal(wallet.availableIrr, 0);
  assert.equal(wallet.recoveryDueIrr, 800);
});

test("future-dated commission reversals remain pending and are not reported as collectible debt", async () => {
  const database = fakeDatabase(async (sql) => {
    assert.match(sql, /available_at/);
    return { rows: [{
      available_ledger_irr: "0",
      pending_ledger_irr: "-500",
      gross_commission_irr: "500000",
      withholding_irr: "50000",
      reserved_irr: "0",
      paid_irr: "0",
      withdrawals_enabled: false,
      min_withdrawal_irr: null,
      max_withdrawal_irr: null,
      settlement_hold_days: null,
      daily_limit_irr: "2000000000",
    }] };
  });
  const service = new AcquisitionWalletService(database);
  const wallet = await service.getWallet(manager);
  assert.equal(wallet.availableIrr, 0);
  assert.equal(wallet.recoveryDueIrr, 0);
  assert.equal(wallet.pendingIrr, -500);
});

test("withdrawal creation serializes on manager row and records a pending request atomically", async () => {
  const statements: string[] = [];
  const database = fakeDatabase(async (sql) => {
    statements.push(sql);
    if (sql.includes("SELECT id FROM users")) return { rows: [{ id: manager }] };
    if (sql.includes("SELECT id, amount_irr, payout_destination_id")) return { rows: [] };
    if (sql.includes("SELECT withdrawals_enabled")) return { rows: [{ withdrawals_enabled: true, min_withdrawal_irr: "10000", max_withdrawal_irr: "1000000", daily_limit_irr: "2000000", monthly_limit_irr: "10000000" }] };
    if (sql.includes("daily_used_irr")) return { rows: [{ daily_used_irr: "0", monthly_used_irr: "0" }] };
    if (sql.includes("daily_used_irr")) return { rows: [{ daily_used_irr: "0", monthly_used_irr: "0" }] };
    if (sql.includes("daily_used_irr")) return { rows: [{ daily_used_irr: "0", monthly_used_irr: "0" }] };
    if (sql.includes("SELECT id FROM acquisition_payout_destinations")) return { rows: [{ id: destination }] };
    if (sql.includes("AS ledger_irr")) return { rows: [{ ledger_irr: "1000000", committed_irr: "100000" }] };
    if (sql.includes("INSERT INTO acquisition_withdrawals")) {
      return { rows: [{ id: withdrawal, amount_irr: "250000", status: "submitted", created_at: new Date() }] };
    }
    return { rows: [] };
  });
  const service = new AcquisitionWalletService(database);
  const result = await service.createWithdrawal(manager, 250000, destination, "A".repeat(32));
  assert.equal(result.status, "submitted");
  assert.equal(result.duplicate, false);
  assert.match(statements[0], /FOR UPDATE/);
  const usageQuery = statements.find((sql) => sql.includes("daily_used_irr"));
  assert.ok(usageQuery?.includes("Asia/Tehran"), "daily/monthly limits must use Tehran calendar boundaries");
  assert.ok(statements.some((sql) => sql.includes("acquisition_withdrawal_events")));
  assert.ok(statements.some((sql) => sql.includes("acquisition.wallet.withdrawal.submitted")));
});


test("daily withdrawal cap blocks requests at the configured 200m toman ceiling", async () => {
  let inserted = false;
  let usageQuery = "";
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("SELECT id FROM users")) return { rows: [{ id: manager }] };
    if (sql.includes("SELECT id, amount_irr, payout_destination_id")) return { rows: [] };
    if (sql.includes("SELECT withdrawals_enabled")) return { rows: [{
      withdrawals_enabled: true,
      min_withdrawal_irr: "10",
      max_withdrawal_irr: "5000000000",
      daily_limit_irr: "2000000000",
      monthly_limit_irr: "10000000000",
    }] };
    if (sql.includes("daily_used_irr")) {
      usageQuery = sql;
      return { rows: [{ daily_used_irr: "2000000000", monthly_used_irr: "2000000000" }] };
    }
    if (sql.includes("INSERT INTO acquisition_withdrawals")) inserted = true;
    return { rows: [] };
  });
  const service = new AcquisitionWalletService(database);
  await assert.rejects(
    () => service.createWithdrawal(manager, 10, destination, "D".repeat(32)),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(inserted, false);
  assert.match(usageQuery, /Asia\/Tehran/);
});


test("wallet policy rejects a maximum above the fixed daily ceiling", async () => {
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("SELECT daily_limit_irr")) return { rows: [{ daily_limit_irr: "2000000000", withdrawals_enabled: false }] };
    throw new Error("Policy must be rejected before writes.");
  });
  const service = new AcquisitionWalletService(database);
  await assert.rejects(
    () => service.updatePolicy("00000000-0000-4000-8000-000000000004", {
      minimumWithdrawalIrr: 1000,
      maximumWithdrawalIrr: 2000000001,
      monthlyLimitIrr: 5000000000,
      settlementHoldDays: 3,
    }),
    (error: unknown) => error instanceof BadRequestException,
  );
});

test("wallet policy updates thresholds without enabling withdrawals", async () => {
  const statements: string[] = [];
  const database = fakeDatabase(async (sql) => {
    statements.push(sql);
    if (sql.includes("SELECT daily_limit_irr")) return { rows: [{ daily_limit_irr: "2000000000", withdrawals_enabled: false }] };
    if (sql.includes("UPDATE acquisition_wallet_policy")) return { rows: [{
      withdrawals_enabled: false,
      min_withdrawal_irr: "1000000",
      max_withdrawal_irr: "500000000",
      daily_limit_irr: "2000000000",
      monthly_limit_irr: "1000000000",
      settlement_hold_days: 3,
    }] };
    return { rows: [] };
  });
  const service = new AcquisitionWalletService(database);
  const result = await service.updatePolicy("00000000-0000-4000-8000-000000000004", {
    minimumWithdrawalIrr: 1000000,
    maximumWithdrawalIrr: 500000000,
    monthlyLimitIrr: 1000000000,
    settlementHoldDays: 3,
  });
  assert.equal(result.withdrawalsEnabled, false);
  assert.equal(result.dailyLimitIrr, 2000000000);
  assert.ok(statements.some(sql => sql.includes("acquisition.wallet.policy.updated")));
});


test("withdrawals cannot be enabled until manual bank verification is confirmed", async () => {
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("SELECT withdrawals_enabled")) return { rows: [{
      withdrawals_enabled: false, min_withdrawal_irr: "1000000", max_withdrawal_irr: "500000000",
      daily_limit_irr: "2000000000", monthly_limit_irr: "1000000000", settlement_hold_days: 3,
    }] };
    throw new Error("Activation must be rejected before writes.");
  });
  const service = new AcquisitionWalletService(database);
  await assert.rejects(
    () => service.setWithdrawalsEnabled("00000000-0000-4000-8000-000000000004", true, false),
    (error: unknown) => error instanceof ConflictException,
  );
});

test("owner activation writes enabled state and audit event after policy checks", async () => {
  const statements: string[] = [];
  const auditActions: unknown[] = [];
  const database = fakeDatabase(async (sql, values) => {
    statements.push(sql);
    if (sql.includes("INSERT INTO audit_logs")) auditActions.push(values?.[1]);
    if (sql.includes("SELECT withdrawals_enabled")) return { rows: [{
      withdrawals_enabled: false, min_withdrawal_irr: "1000000", max_withdrawal_irr: "500000000",
      daily_limit_irr: "2000000000", monthly_limit_irr: "1000000000", settlement_hold_days: 3,
    }] };
    if (sql.includes("UPDATE acquisition_wallet_policy")) return { rows: [{
      withdrawals_enabled: true, min_withdrawal_irr: "1000000", max_withdrawal_irr: "500000000",
      daily_limit_irr: "2000000000", monthly_limit_irr: "1000000000", settlement_hold_days: 3,
    }] };
    return { rows: [] };
  });
  const service = new AcquisitionWalletService(database);
  const result = await service.setWithdrawalsEnabled("00000000-0000-4000-8000-000000000004", true, true);
  assert.equal(result.withdrawalsEnabled, true);
  assert.ok(statements.some(sql => sql.includes("INSERT INTO audit_logs")));
  assert.ok(auditActions.includes("acquisition.wallet.withdrawals.enabled"));
});

test("owner can disable withdrawals without activation prerequisites", async () => {
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("SELECT withdrawals_enabled")) return { rows: [{
      withdrawals_enabled: true, min_withdrawal_irr: null, max_withdrawal_irr: null,
      daily_limit_irr: "2000000000", monthly_limit_irr: null, settlement_hold_days: null,
    }] };
    if (sql.includes("UPDATE acquisition_wallet_policy")) return { rows: [{
      withdrawals_enabled: false, min_withdrawal_irr: null, max_withdrawal_irr: null,
      daily_limit_irr: "2000000000", monthly_limit_irr: null, settlement_hold_days: null,
    }] };
    return { rows: [] };
  });
  const service = new AcquisitionWalletService(database);
  const result = await service.setWithdrawalsEnabled("00000000-0000-4000-8000-000000000004", false, false);
  assert.equal(result.withdrawalsEnabled, false);
});

test("withdrawal request fails when available balance is insufficient", async () => {
  let inserted = false;
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("SELECT id FROM users")) return { rows: [{ id: manager }] };
    if (sql.includes("SELECT id, amount_irr, payout_destination_id")) return { rows: [] };
    if (sql.includes("SELECT withdrawals_enabled")) return { rows: [{ withdrawals_enabled: true, min_withdrawal_irr: "10000", max_withdrawal_irr: "1000000", daily_limit_irr: "2000000", monthly_limit_irr: "10000000" }] };
    if (sql.includes("daily_used_irr")) return { rows: [{ daily_used_irr: "0", monthly_used_irr: "0" }] };
    if (sql.includes("SELECT id FROM acquisition_payout_destinations")) return { rows: [{ id: destination }] };
    if (sql.includes("AS ledger_irr")) return { rows: [{ ledger_irr: "100000", committed_irr: "50000" }] };
    if (sql.includes("INSERT INTO acquisition_withdrawals")) inserted = true;
    return { rows: [] };
  });
  const service = new AcquisitionWalletService(database);
  await assert.rejects(
    () => service.createWithdrawal(manager, 60000, destination, "B".repeat(32)),
    (error: unknown) => error instanceof ConflictException,
  );
  assert.equal(inserted, false);
});

test("withdrawal cancellation writes an immutable audit record", async () => {
  const statements: Array<{ sql: string; values?: unknown[] }> = [];
  const database = fakeDatabase(async (sql, values) => {
    statements.push({ sql, values });
    if (sql.includes("SELECT id, status FROM acquisition_withdrawals")) {
      return { rows: [{ id: withdrawal, status: "submitted" }] };
    }
    return { rows: [] };
  });
  const service = new AcquisitionWalletService(database);
  const result = await service.cancelWithdrawal(manager, withdrawal);
  assert.equal(result.status, "cancelled");
  const audit = statements.find((entry) => entry.sql.includes("INSERT INTO audit_logs"));
  assert.ok(audit);
  assert.match(audit?.sql ?? "", /acquisition\.wallet\.withdrawal\.cancelled/);
  assert.equal(audit?.values?.[1], withdrawal);
});

test("withdrawal review writes an audit record for the decision", async () => {
  const reviewer = "00000000-0000-4000-8000-000000000004";
  const statements: Array<{ sql: string; values?: unknown[] }> = [];
  const database = fakeDatabase(async (sql, values) => {
    statements.push({ sql, values });
    if (sql.includes("SELECT id, manager_user_id, payout_destination_id")) {
      return { rows: [{ id: withdrawal, manager_user_id: manager, payout_destination_id: destination, status: "submitted" }] };
    }
    if (sql.includes("SELECT id FROM acquisition_payout_destinations")) return { rows: [{ id: destination }] };
    return { rows: [] };
  });
  const service = new AcquisitionWalletService(database);
  const result = await service.reviewWithdrawal(reviewer, withdrawal, "approved");
  assert.equal(result.status, "approved");
  const audit = statements.find((entry) => entry.sql.includes("INSERT INTO audit_logs"));
  assert.ok(audit);
  assert.equal(audit?.values?.[1], "acquisition.wallet.withdrawal.approved");
});

test("a manager cannot approve their own withdrawal", async () => {
  const database = fakeDatabase(async (sql) => {
    assert.match(sql, /FOR UPDATE/);
    return { rows: [{ id: withdrawal, manager_user_id: manager, status: "submitted" }] };
  });
  const service = new AcquisitionWalletService(database);
  await assert.rejects(
    () => service.reviewWithdrawal(manager, withdrawal, "approved"),
    (error: unknown) => error instanceof ForbiddenException,
  );
});


test("withdrawal approval is blocked until the exact payout destination is verified", async () => {
  const reviewer = "00000000-0000-4000-8000-000000000004";
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("SELECT id, manager_user_id, payout_destination_id")) {
      return { rows: [{ id: withdrawal, manager_user_id: manager, payout_destination_id: destination, status: "submitted" }] };
    }
    if (sql.includes("SELECT id FROM acquisition_payout_destinations")) return { rows: [] };
    throw new Error("Unexpected query while verifying payout destination.");
  });
  const service = new AcquisitionWalletService(database);
  await assert.rejects(
    () => service.reviewWithdrawal(reviewer, withdrawal, "approved"),
    (error: unknown) => error instanceof ConflictException,
  );
});

test("the reviewer cannot also mark the withdrawal paid", async () => {
  const reviewer = "00000000-0000-4000-8000-000000000004";
  const database = fakeDatabase(async () => ({
    rows: [{ id: withdrawal, manager_user_id: manager, status: "approved", reviewed_by_user_id: reviewer }],
  }));
  const service = new AcquisitionWalletService(database);
  await assert.rejects(
    () => service.markWithdrawalPaid(reviewer, withdrawal, "BANK-TRANSFER-123"),
    (error: unknown) => error instanceof ForbiddenException,
  );
});

test("idempotent replay returns the original withdrawal only when parameters match", async () => {
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("SELECT id FROM users")) return { rows: [{ id: manager }] };
    if (sql.includes("SELECT id, amount_irr, payout_destination_id")) {
      return { rows: [{ id: withdrawal, amount_irr: "250000", payout_destination_id: destination, status: "submitted" }] };
    }
    throw new Error("No later database query should be needed for a duplicate request.");
  });
  const service = new AcquisitionWalletService(database);
  const result = await service.createWithdrawal(manager, 250000, destination, "C".repeat(32));
  assert.deepEqual(result, { id: withdrawal, status: "submitted", duplicate: true });
});


test("duplicate bank transfer reference is reported as a finance conflict", async () => {
  const reviewer = "00000000-0000-4000-8000-000000000004";
  const database = {
    transaction: async () => {
      const error = new Error("duplicate key") as Error & { code: string; constraint: string };
      error.code = "23505";
      error.constraint = "uq_acquisition_withdrawal_bank_transfer_reference";
      throw error;
    },
  } as unknown as DatabaseService;
  const service = new AcquisitionWalletService(database);

  await assert.rejects(
    () => service.markWithdrawalPaid(reviewer, withdrawal, "BANK-TRANSFER-123"),
    (error: unknown) => {
      if (!(error instanceof ConflictException)) return false;
      const response = error.getResponse();
      return typeof response === "object" && response !== null &&
        "code" in response && response.code === "BANK_TRANSFER_REFERENCE_ALREADY_USED";
    },
  );
});
