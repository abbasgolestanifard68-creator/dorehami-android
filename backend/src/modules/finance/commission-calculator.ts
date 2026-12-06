export const DEFAULT_MANAGER_SHARE_RATE_BPS = 5_000;
export const DEFAULT_MANAGER_DEDUCTION_RATE_BPS = 1_000;
const BASIS_POINTS_DIVISOR = 10_000n;

export type ReferralCommissionInput = {
  eligibleBaseAmountMinor: bigint;
  hasValidManagerAttribution: boolean;
  managerShareRateBps?: number;
  managerDeductionRateBps?: number;
};

export type ReferralCommissionResult = {
  eligibleBaseAmountMinor: bigint;
  managerShareRateBps: number;
  managerDeductionRateBps: number;
  managerGrossShareMinor: bigint;
  dorehamiGrossShareMinor: bigint;
  managerDeductionAmountMinor: bigint;
  managerNetAmountMinor: bigint;
};

function assertRate(rate: number, field: string): void {
  if (!Number.isInteger(rate) || rate < 0 || rate > 10_000) {
    throw new RangeError(field + " must be an integer between 0 and 10000 basis points.");
  }
}

/**
 * Calculates the referral share using integer minor currency units only.
 *
 * BigInt division truncates toward zero. Any split remainder is assigned to
 * Dorehami so the two gross shares always add up to the eligible base exactly.
 * The manager deduction is applied only to the manager's gross share.
 *
 * Signed amounts are supported for refund/adjustment ledger entries. The
 * deduction rate is a product calculation setting, not a statement of
 * statutory tax or VAT treatment.
 */
export function calculateReferralCommission(
  input: ReferralCommissionInput,
): ReferralCommissionResult {
  if (typeof input.eligibleBaseAmountMinor !== "bigint") {
    throw new TypeError("eligibleBaseAmountMinor must be a bigint.");
  }

  const managerShareRateBps = input.hasValidManagerAttribution
    ? (input.managerShareRateBps ?? DEFAULT_MANAGER_SHARE_RATE_BPS)
    : 0;
  const managerDeductionRateBps = input.hasValidManagerAttribution
    ? (input.managerDeductionRateBps ?? DEFAULT_MANAGER_DEDUCTION_RATE_BPS)
    : 0;

  assertRate(managerShareRateBps, "managerShareRateBps");
  assertRate(managerDeductionRateBps, "managerDeductionRateBps");

  const managerGrossShareMinor =
    (input.eligibleBaseAmountMinor * BigInt(managerShareRateBps)) / BASIS_POINTS_DIVISOR;
  const dorehamiGrossShareMinor = input.eligibleBaseAmountMinor - managerGrossShareMinor;
  const managerDeductionAmountMinor =
    (managerGrossShareMinor * BigInt(managerDeductionRateBps)) / BASIS_POINTS_DIVISOR;
  const managerNetAmountMinor = managerGrossShareMinor - managerDeductionAmountMinor;

  return {
    eligibleBaseAmountMinor: input.eligibleBaseAmountMinor,
    managerShareRateBps,
    managerDeductionRateBps,
    managerGrossShareMinor,
    dorehamiGrossShareMinor,
    managerDeductionAmountMinor,
    managerNetAmountMinor,
  };
}
