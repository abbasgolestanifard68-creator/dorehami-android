/**
 * Amounts are in toman. Fractions are returned exactly; settlement rounding
 * must be decided separately before issuing invoices or transfers.
 */
export function referralShares(totalToman: bigint) {
  if (totalToman < 0n) throw new RangeError("Negative subscription amount");
  // Manager receives 50% of the total, less 10% of that share.
  return {
    owner: { numerator: totalToman, denominator: 2n },
    manager: { numerator: totalToman * 9n, denominator: 20n },
    managerTax: { numerator: totalToman, denominator: 20n },
  };
}
