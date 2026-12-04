# Username + password authentication migration

## Decision

The active onboarding direction is username + password, without phone-number verification or OTP. A username is the unique account identifier. A user may create more than one account by choosing a different username for each account.

Device biometric sign-in is an optional convenience on supported Android devices. The app does not receive or store fingerprint/face templates. Android Keystore holds a non-exportable P-256 private key, and the server stores only the corresponding public key and short-lived challenge state. Password remains the recovery/fallback method.

## Age eligibility

The existing 18+ product rule remains in force. Date of birth is collected only to calculate eligibility on the server; it is not an authentication factor or a public profile field. The server must calculate the age using the product's configured timezone and reject users who have not reached 18. Do not trust a client-supplied boolean such as `isAdult`.

## Additive database migration

Migration `007_username_password_identity.sql`:
- Adds nullable `username` and `date_of_birth` columns.
- Adds a case-insensitive unique index for usernames.
- Makes legacy phone columns nullable for newly registered accounts.
- Preserves all existing phone values, verification timestamps, sessions, and audit records.
- Does not delete or rewrite legacy users.

The migration is additive and is not automatically applied to any live database by this commit.

## Required API transition

1. Add public registration accepting username, password, date of birth, and installation ID. Normalize and validate username, calculate age server-side, hash password with Argon2id, and insert transactionally.
2. Add username/password login. Use a generic invalid-credentials response and the existing persistent account lockout.
3. Change device-login challenge lookup from phone to username while retaining installation binding, strong-key signature verification, nonce expiry, one-time consumption, account lockout, and per-account issuance limits.
4. Remove phone-verification predicates from session creation, refresh, access-token authentication, password verification, and device credential lifecycle. Keep active-account and 18+ eligibility checks.
5. Update Android login/registration screens and request payloads together. Never enable registration UI before the matching API is present.
6. Add tests for username normalization/case-insensitive uniqueness, age boundary, password lockout, single active session, biometric challenge replay, wrong installation, revocation, and refresh-token reuse.

## Rollout constraints

- Work only on the feature branch and its pull request.
- Do not modify `main`, merge, deploy, or apply the migration to a production database without explicit approval.
- Keep the disabled OTP endpoints only as legacy compatibility until the username flow is fully implemented and reviewed; the Android UI must not present phone verification as the active signup path after the coordinated switch.
