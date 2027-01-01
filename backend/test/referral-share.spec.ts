import { strict as assert } from "node:assert";
import { test } from "node:test";
import { referralShares } from "../src/referrals/share";

test("manager tax is ten percent of the manager half", () => {
  const s = referralShares(50000n);
  assert.equal(s.owner.numerator / s.owner.denominator, 25000n);
  assert.equal(s.manager.numerator / s.manager.denominator, 22500n);
  assert.equal(s.managerTax.numerator / s.managerTax.denominator, 2500n);
});
test("fractional amounts are preserved without implicit rounding", () => {
  const s = referralShares(1n);
  assert.equal(s.manager.numerator, 9n);
  assert.equal(s.manager.denominator, 20n);
  assert.equal(s.owner.numerator * 10n + s.manager.numerator + s.managerTax.numerator, 20n);
});
test("zero and negative totals", () => {
  assert.equal(referralShares(0n).manager.numerator, 0n);
  assert.throws(() => referralShares(-1n), RangeError);
});
