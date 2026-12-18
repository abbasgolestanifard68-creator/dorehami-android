# Acquisition manager wallet and withdrawals

## Scope in this change

This backend foundation adds manager-owned referral attribution, sale commission ledger entries, encrypted bank destination storage, withdrawal requests, and finance review/manual payout recording. It does not enable withdrawals by default and does not initiate a bank transfer.

## Commission rules

- An attribution is recorded once per referred account and cannot be changed by the account or manager later.
- A subscription order snapshots the acquisition link and manager at order creation.
- Only a server-verified successful subscription payment creates a commission ledger credit.
- Manager gross share is 50% of the verified sale amount. The separate 10% deduction is applied to the manager gross share; the net amount is credited.
- The unique order-credit index and payment callback transaction make repeated callbacks unable to credit the same order twice.
- Refund/chargeback commission reversals still require integration with a verified refund workflow before real sales or withdrawals are enabled.

## Manager endpoints

- GET /v1/acquisition-wallet/me — available, pending, reserved, paid, gross commission, deduction, and policy status.
- GET /v1/acquisition-wallet/links — the manager's own acquisition links.
- GET /v1/acquisition-wallet/payout-destinations — own masked bank destinations only.
- POST /v1/acquisition-wallet/payout-destinations — add an Iranian Sheba; stored as AES-256-GCM ciphertext, with a keyed fingerprint for duplicate detection. Plaintext is never stored or returned.
- GET /v1/acquisition-wallet/withdrawals — own withdrawal history.
- POST /v1/acquisition-wallet/withdrawals — submit an idempotent request against a verified destination.
- POST /v1/acquisition-wallet/withdrawals/:withdrawalId/cancel — cancel only while status is submitted.
- POST /v1/referrals/attribute — record the signed-in user's referral code once; later reassignment is rejected.

## Owner and finance endpoints

- POST /v1/admin/acquisition-links — owner creates a unique link for an account with the acquisition-manager role.
- GET /v1/admin/finance/acquisition-withdrawals/payout-destinations — list active, unverified destinations for finance review; only masked Sheba and manager reference are returned.
- GET /v1/admin/finance/acquisition-wallet-policy — owner-only read of the withdrawal policy.
- PUT /v1/admin/finance/acquisition-wallet-policy — owner-only update of minimum/maximum withdrawal, monthly limit, and settlement hold. The fixed 200,000,000 toman daily cap cannot be changed through this endpoint; saving policy never enables withdrawals.
- POST /v1/admin/finance/acquisition-withdrawals/payout-destinations/:destinationId/verify — finance verifies a destination after manual identity/bank checks.
- GET /v1/admin/finance/acquisition-withdrawals — review queue.
- POST /v1/admin/finance/acquisition-withdrawals/:withdrawalId/review — approve or reject with a reason for rejection.
- POST /v1/admin/finance/acquisition-withdrawals/:withdrawalId/paid — record a completed manual bank transfer and its bank reference. The requester and reviewer cannot be the person recording payment.

## Security and accounting

- Commission and withdrawal event records are append-only.
- A manager row lock serializes balance checks and withdrawal requests; idempotency keys prevent duplicate requests.
- The wallet is calculated from the ledger and withdrawal states, not a client-maintained balance.
- Payout destinations are encrypted with AES-256-GCM. Configure PAYOUT_ENCRYPTION_KEY as 64 hexadecimal characters and PAYOUT_ENCRYPTION_KEY_VERSION in the secret manager. Do not commit either value.
- Separate server-side capabilities protect manager, finance-review, finance-execution, and bank-destination verification actions. The Android finance console is shown only when the authenticated account can access the finance queue; backend capability checks remain authoritative.
- The finance console supports masked Sheba review, approve/reject with a mandatory rejection reason, and recording a completed bank transfer with its reference.
- The owner-only policy editor can save minimum/maximum, monthly limit, and settlement hold values. It cannot change the fixed daily ceiling or enable withdrawals; a separate owner-approved activation step remains unimplemented.
- A paid withdrawal requires a transfer reference. No bank API/provider is called.
- Daily and monthly periods use Asia/Tehran calendar boundaries. The default per-manager daily cap is 2,000,000,000 IRR (200,000,000 toman), applied only when the policy field is null so a later owner-configured value is preserved.

## Disabled-by-default policy

acquisition_wallet_policy starts with withdrawals_enabled = false. The migration seeds a default daily limit of 2,000,000,000 IRR only when no value exists. The owner must still explicitly configure minimum/maximum withdrawal, monthly limit, settlement hold days, encryption key, and the bank verification procedure before enabling withdrawals. The endpoint rejects requests while disabled. No legal tax classification is inferred from the product's 10% deduction rule.

## Remaining work before production use

1. Integrate referral-code capture into registration/deep-link onboarding so attribution is set at the intended first-touch moment.
2. Add verified refund/chargeback processing and append proportional negative commission entries.
3. Add the separate owner-confirmed withdrawal activation endpoint and complete owner approval of payout limits, hold period, encryption-key handling, and Sheba verification procedure.
4. Complete iOS wallet and finance screens; Android manager wallet and finance approval console are implemented in this branch.
5. Connect referral code capture to registration/deep-link onboarding and add verified refund/chargeback reconciliation.
6. Run the latest migration replay, backend tests, Android build, authorization-negative tests, and staging-only end-to-end reconciliation.
6. Review the 10% deduction with a qualified tax/accounting professional; the product rule is not a legal tax determination.
