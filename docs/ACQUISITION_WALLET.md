# Acquisition manager wallet and withdrawals

## Scope

The current implementation provides immutable referral attribution, a commission ledger, encrypted Sheba destinations, manager withdrawal requests, finance review, and manual payout recording. It does not enable withdrawals by default and does not initiate a bank transfer.

## Commission rules

- Referral attribution is recorded once per referred account and cannot be changed by the account or manager later.
- A subscription order snapshots the acquisition link and manager at order creation.
- Only a server-verified successful subscription payment creates a commission ledger credit.
- Manager gross share is 50% of the verified sale amount. A separate 10% deduction is applied to the manager gross share; the net amount is credited.
- Unique order-credit constraints and payment callback idempotency prevent duplicate commission credits.
- Refund/chargeback commission reversals are not yet connected to a verified refund workflow. This is a production blocker before real sales or withdrawals.

## Manager endpoints

- GET /v1/acquisition-wallet/me — available, pending, reserved, paid, gross commission, deduction, and policy status.
- GET /v1/acquisition-wallet/links — the manager's own acquisition links.
- GET /v1/acquisition-wallet/payout-destinations — own masked bank destinations only.
- POST /v1/acquisition-wallet/payout-destinations — add an Iranian Sheba; stored as AES-256-GCM ciphertext with a keyed fingerprint. Plaintext is never stored or returned.
- GET /v1/acquisition-wallet/withdrawals — own withdrawal history.
- POST /v1/acquisition-wallet/withdrawals — submit an idempotent request against a verified destination.
- POST /v1/acquisition-wallet/withdrawals/:withdrawalId/cancel — cancel only while status is submitted.
- POST /v1/referrals/attribute — record the signed-in user's referral code once; later reassignment is rejected.

## Owner and finance endpoints

- POST /v1/admin/acquisition-links — owner creates a unique link for an account with the acquisition-manager role.
- GET /v1/admin/finance/acquisition-withdrawals/payout-destinations — list active, unverified destinations for finance review; only masked Sheba and manager reference are returned.
- GET /v1/admin/finance/acquisition-wallet-policy — owner-only read of the withdrawal policy.
- PUT /v1/admin/finance/acquisition-wallet-policy — owner-only update of minimum/maximum withdrawal, monthly limit, and settlement hold. The fixed 200,000,000 toman daily cap cannot be changed through this endpoint; saving policy never enables withdrawals.
- PUT /v1/admin/finance/acquisition-wallet-policy/withdrawals-state — explicit owner activation or emergency stop. Activation requires the exact confirmation phrase, complete policy, the fixed daily ceiling of 2,000,000,000 IRR, a configured encryption key, and owner confirmation that manual Sheba verification is ready.
- POST /v1/admin/finance/acquisition-withdrawals/payout-destinations/:destinationId/verify — finance verifies a destination after manual identity/bank checks.
- GET /v1/admin/finance/acquisition-withdrawals — review queue.
- POST /v1/admin/finance/acquisition-withdrawals/:withdrawalId/review — approve or reject with a reason for rejection.
- POST /v1/admin/finance/acquisition-withdrawals/:withdrawalId/paid — record a completed manual bank transfer and its bank reference. The requester and reviewer cannot be the person recording payment.

## Security and accounting

- Commission and withdrawal event records are append-only.
- A manager row lock serializes balance checks and withdrawal requests; idempotency keys prevent duplicate requests.
- Android stores the complete pending withdrawal request encrypted in the app's private session storage, scoped to the signed-in username. The same key, amount, and destination are reused after app restart or an ambiguous network failure.
- iOS stores the complete pending request per username and restores the original amount/destination for a safe retry. The iOS XCTest suite covers persistence, account isolation, clearing, and invalid payload handling; native XCTest has not yet run on macOS.
- The wallet is calculated from the server ledger and withdrawal states, not a client-maintained balance.
- Payout destinations use AES-256-GCM. Configure PAYOUT_ENCRYPTION_KEY as 64 hexadecimal characters and PAYOUT_ENCRYPTION_KEY_VERSION in the secret manager. Never commit either value.
- Separate server-side capabilities protect manager, finance-review, finance-execution, and bank-destination verification actions. Backend capability checks remain authoritative.
- The owner-only policy editor can save minimum/maximum, monthly limit, and settlement hold values. It cannot change the fixed daily ceiling or enable withdrawals.
- A paid withdrawal requires a transfer reference. No bank API/provider is called.
- Daily and monthly periods use Asia/Tehran calendar boundaries. The per-manager daily cap is 2,000,000,000 IRR (200,000,000 toman), and counts submitted, under-review, approved, processing, and paid requests.

## Disabled-by-default policy

acquisition_wallet_policy starts with withdrawals_enabled = false. The migration seeds a default daily limit of 2,000,000,000 IRR only when no value exists. The owner must configure minimum/maximum withdrawal, monthly limit, settlement hold, encryption key, and the manual Sheba verification process before explicitly enabling withdrawals. No legal tax classification is inferred from the product's 10% deduction rule.

## Current implementation and validation

- Backend and Android CI for PR #88 passed: migration replay twice, schema verification, typecheck, unit/integration tests, backend build, Android unit tests, debug APK assembly, and artifact upload.
- Android manager wallet and finance review screens are included in PR #88.
- Native SwiftUI wallet and finance screens are included in PR #89; the API paths were checked against PR #88. PR #89 still requires native macOS build/test.
- Both PRs remain open and unmerged. No production migration, bank transfer, payment, deployment, or release has occurred.

## Remaining work before production use

1. Integrate verified refund/chargeback processing and append proportional negative commission entries.
2. Select and integrate a payment provider; verify callbacks, reversals, reconciliation, and staging end-to-end.
3. Configure and rotate the payout encryption key through a secret manager, and document the manual bank/identity verification process.
4. Run native XcodeGen, xcodebuild, and XCTest on macOS after explicit approval for any paid runner.
5. Run authorization-negative tests and staging-only reconciliation/load tests with synthetic data.
6. Review the 10% deduction with a qualified tax/accounting professional; the product rule is not a legal tax determination.
