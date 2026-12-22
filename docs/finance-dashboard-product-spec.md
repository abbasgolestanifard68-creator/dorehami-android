# Finance dashboard: product specification

## Owner dashboard
- Summary cards: gross sales, VAT, confirmed refunds, net sales, eligible commission base, manager gross share, manager tax, manager payable, owner share.
- Filters: Tehran day or inclusive date range, acquisition manager, acquisition link, product, order status.
- Breakdown table: manager, link, order count, gross, refund, net, eligible base, shares and tax.
- Detail view: transaction reference, event date, order, refund adjustment, amounts and currency.
- Export should use the same filter scope as the screen; export is a future feature until implemented.
- Empty state: no matching transactions; do not imply a failed request means zero sales.
- Loading and error states must be distinct; retry should preserve filters.

## Acquisition manager
- Show own links, own sales, own gross share, tax and payable share.
- Separate wallet available balance, pending withdrawals, paid withdrawals and rejected requests.
- A submitted request is not a completed bank transfer.
- Display withdrawal status and reason where applicable; show masked destination.
- Never present the gross manager share as the amount available to withdraw.

## Reconciliation
- Link report entries to ledger events and wallet transactions using stable identifiers.
- A refund can be partial; reconcile each confirmed refund once.
- Do not infer wallet balance from sales totals; include prior withdrawals and adjustments.
- Show a reconciliation discrepancy as an operational issue, not as a fabricated balance.
- Date filters apply to event time, not necessarily original order time.

## Acceptance examples
1. Eligible base 100,000 toman: manager gross 50,000; tax 5,000; manager payable 45,000; owner 50,000.
2. With no sales, show an empty report and zero totals only if the service confirms them.
3. Two links under one manager: link-filtered totals equal the sum of corresponding rows.
4. A confirmed partial refund reduces the relevant amounts once; pending refunds do not count as confirmed.
5. Withdrawal cancellation restores the reservation; approval alone does not mark a transfer paid.
6. Display IRR-to-toman conversion consistently and retain integer amounts in storage.

## Integration notes
- Reporting source was ported from PR #67; its original controller and module use a different authorization layout from the integration branch. Do not copy them blindly.
- Reporting endpoints and UI binding are not yet integrated or runtime-verified.
- AcquisitionWalletModule currently lists AdminAcquisitionWalletPolicyController in controllers; confirm its import before compiling.
- Confirm actual database schema and joins for multiple refunds and orders before relying on aggregate totals.
- No production payment or deployment is authorized by this document.
