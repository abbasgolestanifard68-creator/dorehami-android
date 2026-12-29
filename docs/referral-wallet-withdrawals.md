# کیف پول مدیر جذب و برداشت سهم

Status: product specification; backend ledger, withdrawal API, mobile UI and payout-provider integration are not yet implemented. This document must not be interpreted as permission to initiate real payments.

## Product decision
Every acquisition manager has an in-app wallet showing their own net payable share from eligible subscription sales attributed to their immutable referral links. The manager can submit a withdrawal request from that wallet and track its status inside Dorehami.

The existing commercial split remains unchanged:
- 50% gross share for the acquisition manager.
- 50% gross share for Dorehami.
- The existing 10% deduction is calculated against the manager's gross 50% share, as a separate ledger entry.
- The wallet balance is the manager's net payable amount after the 10% product deduction, refunds/chargebacks and other explicitly approved deductions. The 10% must not be described as a confirmed statutory tax rate without legal/tax review.

## Wallet screens
The acquisition manager sees only their own wallet:
- Available balance (withdrawable now).
- Pending balance (earned but not yet eligible for withdrawal).
- Reserved balance (temporarily locked by an open withdrawal request).
- Lifetime earned, total withdrawn and total adjustments.
- Transaction history with date, amount, type, referral link/order reference and status.
- Withdrawal history with request number, amount, destination masked as IR***, created/processed timestamps and status.

All money is stored as integer IRR (rial). UI may additionally show toman by dividing by 10; calculations and API values remain IRR.

## Earning and availability rules
1. Only a payment confirmed by the server and attributed to a valid referral link can create an earning.
2. Earning calculation is performed on the backend from the immutable purchase attribution and the approved sale-sharing basis; the client never supplies a commission amount.
3. For a qualifying sale of 100,000 toman: manager gross share = 50,000 toman; Dorehami share = 50,000 toman; manager deduction = 5,000 toman; manager net earning = 45,000 toman before any other separately approved adjustment.
4. Earning enters pending balance until the subscription payment's configurable settlement/hold period expires and refund/chargeback checks are clear. The hold period is an owner-controlled setting; no arbitrary number is hard-coded in this specification.
5. Refunds, partial refunds, chargebacks and payment reversals create linked negative ledger entries. They never delete or rewrite historical entries. If a reversal occurs after withdrawal, create a negative manager balance and offset future earnings; do not silently debit a bank account.
6. No referral attribution means no acquisition-manager commission.
7. Duplicate payment webhooks and duplicate earning jobs must be idempotent.

## Withdrawal flow
1. Manager opens Wallet and chooses Withdraw.
2. The app shows available amount, destination and any configured minimum/maximum/fee before confirmation.
3. Manager selects a previously verified bank destination or adds a destination. The destination is a Sheba/IBAN associated with the manager's verified identity; full bank details are never shown in general admin or other managers' views.
4. The app validates amount against available balance and server-configured limits. It does not trust client balance or amount calculations.
5. On submission, one database transaction locks the wallet, checks the balance, creates a unique withdrawal request, reserves the amount and writes an immutable ledger entry. Idempotency prevents double submission.
6. Manager receives a request number and can track: submitted, under_review, approved, processing, paid, rejected, cancelled, or failed.
7. A rejected/cancelled/failed request releases the reservation through a compensating ledger entry. A paid request is settled only after a finance operator records the bank transfer reference and confirms the transfer.
8. Until a payout provider is selected and integrated, fulfillment is manual bank transfer by authorized finance staff. The app may accept and track requests, but must not claim automatic transfer or trigger a bank payment.
9. A manager may cancel only while the request is still submitted and has not been approved/processing. After that, staff must resolve it with a recorded reason.
10. Minimum withdrawal, maximum per request, daily/monthly limits, payout fee and settlement hold duration are owner-configurable. If no minimum/limits are configured, the app must not invent them; withdrawals remain disabled until the owner configures and approves the policy.

## Admin and finance controls
- Acquisition managers can read only their own wallet, destinations and withdrawal requests.
- Finance staff can review withdrawal requests and record processing/paid/rejected/failed decisions only with the dedicated payout capability.
- Owner can configure limits, fees, settlement hold period, suspend withdrawals and grant/revoke payout capabilities.
- Finance report remains read-only unless an explicit payout capability is also assigned. finance.read alone must never authorize paying out.
- Every decision requires actor ID, timestamp, reason, request ID and immutable audit event.
- High-risk actions (changing destination, adding bank destination, approving payout, marking paid) require step-up authentication/MFA and notifications to the manager.
- No manager can approve or pay their own withdrawal. Separation of duties is enforced server-side.
- Exported reports mask Sheba except for authorized finance/owner views.

## Data model and integrity
Implement append-only wallet ledger, not a mutable balance column as the source of truth:
- referral_wallet_accounts: one account per acquisition manager, currency, status and timestamps.
- referral_wallet_ledger: immutable signed amount in IRR, entry type, unique source reference, idempotency key, effective time, actor, and optional reversal link.
- referral_payout_destinations: encrypted Sheba, masked display, verified identity reference, verification state, created/disabled timestamps.
- referral_withdrawal_requests: unique request number, wallet, amount, destination snapshot/reference, status, reservation ledger entry, payout reference, reviewer/processor IDs and timestamps.
- referral_withdrawal_events: append-only state transitions and reasons.
- referral_wallet_settings: owner-controlled minimum/maximum, fees, hold period, daily/monthly caps and enabled flag.

Use database constraints and row-level transaction locking to prevent negative available balances, duplicate reservations, double payment and cross-manager access. A paid request cannot transition back to an unpaid state; corrections use compensating entries and audited reversal events.

## Suggested API contract
- GET /v1/referral-wallet/me — balances and policy summary for the authenticated manager.
- GET /v1/referral-wallet/me/transactions — paginated own ledger.
- GET /v1/referral-wallet/me/withdrawals — own withdrawal requests.
- POST /v1/referral-wallet/me/destinations — add Sheba destination (verification required).
- POST /v1/referral-wallet/me/withdrawals — create request with amount, destination ID and idempotency key.
- POST /v1/referral-wallet/me/withdrawals/:id/cancel — cancel only when allowed.
- Finance-only endpoints to list/review/approve/reject/process/mark paid, each protected by a dedicated payout capability and step-up authentication.
- Owner-only endpoints to configure withdrawal policy and suspend/re-enable withdrawals.

## Acceptance and security tests
- Manager A cannot read Manager B's balance, transactions, bank destination or withdrawal request by changing IDs.
- Client cannot set their own commission, balance, status, payout reference or reviewer.
- Two concurrent withdrawal requests cannot reserve more than the available balance.
- Replayed idempotency key/webhook cannot duplicate earnings, reservations or payouts.
- Refund and chargeback adjustments reconcile with the original earning and preserve history.
- A payout cannot be marked paid without a unique transfer reference and authorized finance actor.
- A finance-read-only user cannot approve or pay.
- Manager cannot approve or pay their own request.
- Destination changes require step-up authentication and notify the account owner.
- Every state transition and ledger mutation is auditable and non-destructive.
- Automated tests cover integer IRR/toman display conversion, partial refunds, insufficient balance, limits, cancellation, failure release and payout reconciliation.

## Dependencies before real withdrawals
- Referral attribution and subscription-sale commission ledger must exist and be reconciled.
- Owner must approve minimum/maximum amounts, settlement hold, fees, daily/monthly limits and Sheba verification method.
- Payment/payout provider must be selected and integrated, or manual bank transfer SOP and finance authorization must be approved.
- Legal/tax treatment of the 10% deduction and bank-transfer records must be reviewed.
- Complete staging tests and explicit owner approval are required before enabling withdrawals in production.