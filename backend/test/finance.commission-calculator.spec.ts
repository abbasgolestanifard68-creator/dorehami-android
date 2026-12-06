import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateReferralCommission,
  DEFAULT_MANAGER_DEDUCTION_RATE_BPS,
  DEFAULT_MANAGER_SHARE_RATE_BPS,
} from "../src/modules/finance/commission-calculator";

test("default referral commission splits 100000 into 50/50 and deducts 10% from manager share", () => {
  const result = calculateReferralCommission({
    eligibleBaseAmountMinor: 100_000n,
    hasValidManagerAttribution: true,
  });

  assert.deepEqual(result, {
    eligibleBaseAmountMinor: 100_000n,
    managerShareRateBps: 5_000,
    managerDeductionRateBps: 1_000,
    managerGrossShareMinor: 50_000n,
    dorehamiGrossShareMinor: 50_000n,
    managerDeductionAmountMinor: 5_000n,
    managerNetAmountMinor: 45_000n,
  });
});

test("unattributed sales belong fully to Dorehami and carry no manager deduction", () => {
  const result = calculateReferralCommission({
    eligibleBaseAmountMinor: 100_000n,
    hasValidManagerAttribution: false,
  });

  assert.equal(result.managerGrossShareMinor, 0n);
  assert.equal(result.dorehamiGrossShareMinor, 100_000n);
  assert.equal(result.managerDeductionAmountMinor, 0n);
  assert.equal(result.managerNetAmountMinor, 0n);
  assert.equal(result.managerShareRateBps, 0);
  assert.equal(result.managerDeductionRateBps, 0);
});

test("odd minor-unit remainder is assigned to Dorehami without losing money", () => {
  const result = calculateReferralCommission({
    eligibleBaseAmountMinor: 101n,
    hasValidManagerAttribution: true,
  });

  assert.equal(result.managerGrossShareMinor, 50n);
  assert.equal(result.dorehamiGrossShareMinor, 51n);
  assert.equal(
    result.managerGrossShareMinor + result.dorehamiGrossShareMinor,
    result.eligibleBaseAmountMinor,
  );
});

test("refund ledger entries are calculated symmetrically with signed integer amounts", () => {
  const result = calculateReferralCommission({
    eligibleBaseAmountMinor: -100_000n,
    hasValidManagerAttribution: true,
  });

  assert.equal(result.managerGrossShareMinor, -50_000n);
  assert.equal(result.dorehamiGrossShareMinor, -50_000n);
  assert.equal(result.managerDeductionAmountMinor, -5_000n);
  assert.equal(result.managerNetAmountMinor, -45_000n);
});

test("custom rates are snapshotted and used without floating point", () => {
  const result = calculateReferralCommission({
    eligibleBaseAmountMinor: 12_345n,
    hasValidManagerAttribution: true,
    managerShareRateBps: 4_000,
    managerDeductionRateBps: 750,
  });

  assert.equal(result.managerGrossShareMinor, 4_938n);
  assert.equal(result.dorehamiGrossShareMinor, 7_407n);
  assert.equal(result.managerDeductionAmountMinor, 370n);
  assert.equal(result.managerNetAmountMinor, 4_568n);
});

test("manager rates must be integer basis points in the supported range", () => {
  assert.throws(
    () => calculateReferralCommission({
      eligibleBaseAmountMinor: 100n,
      hasValidManagerAttribution: true,
      managerShareRateBps: 5_000.5,
    }),
    RangeError,
  );
  assert.throws(
    () => calculateReferralCommission({
      eligibleBaseAmountMinor: 100n,
      hasValidManagerAttribution: true,
      managerDeductionRateBps: 10_001,
    }),
    RangeError,
  );
});

test("money values must not enter the calculation as JavaScript numbers", () => {
  assert.throws(
    () => calculateReferralCommission({
      eligibleBaseAmountMinor: 100 as unknown as bigint,
      hasValidManagerAttribution: true,
    }),
    TypeError,
  );
});

test("default rates remain 50% and 10% of the manager gross share", () => {
  assert.equal(DEFAULT_MANAGER_SHARE_RATE_BPS, 5_000);
  assert.equal(DEFAULT_MANAGER_DEDUCTION_RATE_BPS, 1_000);
});
