# Dorehami: finance reporting and acquisition wallet integration

## Scope
Reporting service and wallet are separate components. This document defines the product contract for connecting them; it does not certify a running deployment.

## Financial figures
- Gross sales: actual paid order amount, including VAT.
- Refunds: confirmed refund amount, shown as a positive figure.
- Net sales: gross sales minus confirmed refunds.
- Commission base: eligible amount after adjustments; do not assume it equals net sales.
- Manager gross share and owner gross share: 50% each of the eligible base.
- Manager tax: 10% of manager gross share; manager payable = gross share minus tax.
- Store amounts in IRR; show toman in UI with explicit conversion (10 IRR = 1 toman).
- Preserve historical ledger entries and represent refunds as adjustments; do not deduct a refund twice.

## Example (toman)
Eligible base 100,000; manager gross 50,000; manager tax 5,000; manager payable 45,000; owner share 50,000. Gross order amount and VAT must be shown separately when different from eligible base.

## Reporting
- Admin: totals and breakdown by manager and acquisition link.
- Manager: own totals and own ledger only.
- Filter by Tehran calendar day or inclusive date range; reject incomplete or reversed ranges.
- Show currency separately, and use the same filter scope for totals and details.
- A report date refers to ledger event time; clarify this in the interface.
- Do not sum balances across currencies.

## Wallet and withdrawal
- Show available balance separately from pending withdrawals and paid amounts.
- A submitted withdrawal reserves funds; cancellation or rejection releases the reservation.
- Approval is not payment. Mark paid only after a recorded transfer reference.
- Preserve destination verification and admin approval; daily withdrawal cap 200,000,000 toman.
- Display manager payable, tax, and owner share separately.
- A report is not a wallet balance: reconcile via ledger entries and withdrawal state.

## Acceptance scenarios
1. A sale with no refund: reconcile gross, VAT, eligible base and both shares.
2. A partial confirmed refund: reverse only the corresponding commission amounts; show refund once.
3. A pending refund: exclude from confirmed refund totals.
4. A withdrawal cancellation: release reservation and record the event.
5. A paid withdrawal: reflect the transfer once, with reference.
6. Filter by link and Tehran date; sum detail rows against the summary.
7. Test rounding in integer minor units and display conversion.
8. Verify multiple orders and multiple partial refunds do not multiply totals in joins.
9. Verify a report with no events returns an empty result or explicit zero state.
10. Validate manager scope and admin views before release.

## Integration checklist
- Confirm reporting module registration and dependencies against the current branch.
- Compare schema and query joins with migrations; validate partial refund aggregation.
- Connect admin dashboard and manager views to the reporting endpoints.
- Run unit and database integration tests in a free local environment.
- Record test results and unresolved issues before merging to main.

## Status
Specification only. Runtime integration, database tests, and main merge are pending.
