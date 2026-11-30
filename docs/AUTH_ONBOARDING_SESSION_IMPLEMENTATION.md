# Authentication Phase 2 — Onboarding, Password and Session Design

**Date:** 2026-11-30  
**Status:** Engineering design baseline for Issue #27; implementation not yet claimed.  
**Parent baseline:** OTP challenge pilot in PR #23.  
**Branch:** `codex/auth-onboarding-sessions-2026-11-30`

## 1. Scope and non-regression

This phase completes the authentication vertical slice after OTP ownership verification. It preserves all approved Dorehami requirements:
- verified phone is the account's unique identity anchor;
- after OTP verification, the user chooses a personal password;
- server-enforced 18+ eligibility;
- one active session per account;
- three consecutive wrong password attempts trigger a persistent five-hour lockout;
- Android biometric-first sign-in is device-bound, with password fallback;
- OTP and onboarding credentials never authorize ordinary APIs;
- all enforcement is server-side.

This design does not authorize a delivery-provider purchase, paid hosting, production deployment, merge to `main`, or any public launch.

## 2. Current baseline and integration blockers

The existing NestJS OTP pilot implements challenge creation, CSPRNG OTP generation, HMAC-SHA256 OTP digests, persistent PostgreSQL quotas, resend serialization, attempt limits and one-time onboarding grants. Its delivery adapter is intentionally disabled and fails closed.

The current Android OTP PR and backend pilot do not share a compatible contract:
- Android expects a `challengeId` from request; backend currently returns only a generic message.
- Android submits `challengeId` + code + install ID; backend currently verifies by phone + code.
- Android calls `POST /auth/profile/complete`; the backend route does not exist.
- No live delivery provider is connected.

No end-to-end authentication claim is valid until these mismatches are resolved and contract tests pass.

## 3. Target state machine

```text
UNAUTHENTICATED
  -> OTP_REQUESTED
  -> OTP_VERIFIED (short-lived onboarding grant)
  -> PROFILE_AND_PASSWORD_SUBMITTED
  -> ACCOUNT_CREATED + SESSION_ISSUED (one DB transaction)
  -> AUTHENTICATED
  -> REFRESH_ROTATED
  -> LOGGED_OUT / SESSION_REVOKED
```

Failure paths:
- OTP expired, invalidated, replayed or attempt-limited -> restart OTP request after rate limit/cooldown.
- Onboarding grant expired/replayed -> reject; user must re-verify phone.
- Underage or invalid profile -> reject without consuming a valid grant unless the product explicitly chooses to burn grants on validation failures; default is validate all fields and hash password first, then atomically consume grant and insert account.
- Duplicate verified phone -> generic conflict response that does not reveal account details.
- Password lockout -> reject login until the original `locked_until`; repeated requests during lockout must not extend it.

## 4. OTP challenge API contract recommendation

Prefer an opaque challenge handle over resending the phone number on verify:
- `POST /auth/otp/request` request: `{ phone }`
- successful provider delivery: `202 { challengeId, expiresInSeconds, resendAfterSeconds }`
- `POST /auth/otp/verify` request: `{ challengeId, code }`
- successful verify: `200 { verified: true, onboardingToken, expiresInSeconds }`
- invalid/expired/replayed code: generic `200 { verified: false }` (rate limit remains 429).

The challenge ID is a random opaque identifier, not an authorization credential. Store its UUID/opaque ID in the challenge row. Verification resolves the challenge server-side and derives the phone HMAC from the row. The onboarding token remains a separate 256-bit bearer credential, short-lived, one-time, digest-only at rest, and scoped exclusively to onboarding.

Never return OTP plaintext or include it in logs. Do not reveal account existence in the request response. Apply request quotas to phone/IP and verify quotas to challenge/phone/IP; all quotas persist across restarts. Configure trusted proxy CIDRs explicitly before using forwarded IP headers.

Alternative is to retain phone + code verification and adjust Android accordingly. Product/API owners must choose one contract and implement it consistently; do not support two divergent contracts indefinitely.

## 5. Account and onboarding persistence

Recommended logical tables (adapt names to the existing repository conventions):

### users
- `id uuid primary key`
- `phone_e164 text not null`
- `phone_verified_at timestamptz not null`
- `password_hash text not null`
- `first_name`, `last_name`, `username_normalized`
- `birth_date date not null`
- `gender` constrained to approved values including `unspecified`
- `instagram_id_normalized nullable`
- `status`, `created_at`, `updated_at`

Constraints:
- unique canonical `phone_e164` (or unique keyed phone identity if privacy architecture requires it, while retaining a recoverable encrypted value for actual phone delivery);
- unique normalized username;
- partial unique normalized Instagram ID where non-null;
- validated date and field constraints;
- no client-supplied `phone_verified_at`.

Important: the existing OTP pilot intentionally stores only an HMAC phone identifier in its OTP tables. Account records still need a deliberate phone-data protection design because the service must later deliver OTPs and support account operations. Do not silently store raw phone in new tables without a documented encryption/access/logging policy. A practical design is envelope-encrypted E.164 at rest plus a keyed deterministic HMAC lookup column with a unique index.

### onboarding grant consumption
Implement a single repository transaction:
1. Validate all request fields and server-calculated age.
2. Normalize username/Instagram and check password policy.
3. Compute Argon2id password hash outside the DB transaction.
4. Begin transaction.
5. Atomically consume an unexpired, unused onboarding grant by token digest and return its verified phone identity.
6. Insert user with server-controlled `phone_verified_at`.
7. Insert first session and refresh-token record.
8. Commit.

Any unique constraint failure, session insertion failure or other error rolls back grant consumption and user creation together. This prevents a consumed grant with no account, or duplicate account creation under concurrent requests.

### age calculation
- Accept strict `YYYY-MM-DD` date-only input; reject impossible dates and future dates.
- Calculate eligibility server-side using the configured product business timezone (`Asia/Tehran`) and calendar-date arithmetic, not client time or a simple 18*365-day duration.
- Reject anyone who has not reached their 18th birthday on the current Tehran calendar date.
- Store date-only data as PostgreSQL `date`; never trust a client `isAdult` flag.

## 6. Password security and lockout

- Use Argon2id with a maintained library, benchmark parameters on the target server class and store the encoded hash (algorithm + parameters + salt).
- Never store plaintext, reversible-encrypted passwords or unsalted fast hashes.
- Enforce a documented minimum length and reasonable maximum input size; allow password managers and Unicode. Avoid arbitrary composition rules.
- Use constant-time library verification and generic authentication errors.
- Apply independent per-account, per-IP and device-risk throttles.

### Five-hour lockout semantics
Persistent table `auth_login_attempts` (or equivalent):
- keyed by user ID once the account is identified; add privacy-safe normalized identifier buckets for unknown accounts to resist enumeration and distributed abuse;
- `consecutive_failures`, `locked_until`, `updated_at`.

Atomic wrong-password transaction:
- lock the row (`SELECT ... FOR UPDATE`) or use a single conditional upsert;
- if `locked_until > now()`, reject without changing `locked_until` or the failure counter;
- otherwise increment consecutive failures;
- when the count reaches 3, set `locked_until = now() + interval '5 hours'` exactly once;
- do not extend an existing lock by repeated login attempts;
- return generic auth error and safe retry-after metadata only if product UX permits.

Successful password authentication atomically resets the consecutive failure count and expired lock state before session issuance. OS biometric failures do not increment this server password counter. Biometric must not bypass a server-side account lock.

## 7. Sessions, access tokens and refresh rotation

Recommended model:
- `auth_sessions`: session ID, user ID, installation metadata (untrusted), created/last-seen, expires/revoked timestamps, revocation reason, coarse risk metadata.
- `auth_refresh_tokens`: token ID, session ID, family ID, SHA-256 token digest, issued/expiry/used/revoked timestamps, replacement token ID.
- Unique partial index permits only one active session per user.

Issuance:
- generate high-entropy opaque refresh token (at least 256 bits); store only SHA-256 digest.
- short-lived access JWT (e.g. 5–15 minutes; finalize after threat model), signed with asymmetric key and `kid` for rotation; validate issuer, audience, expiry and algorithm allowlist.
- never store refresh token plaintext in DB or logs.
- client stores refresh credential using Android Keystore-backed encrypted storage.

Refresh:
1. Lock token/session rows.
2. Reject revoked, expired, unknown or previously-used refresh token.
3. Mark presented token used and insert a new token digest in the same transaction.
4. Return new access + refresh tokens.
5. If a previously-used token is replayed, revoke the token family/session and emit a security audit event.

Logout:
- revoke session and all active refresh tokens transactionally.
- Access JWTs are short-lived; if immediate access-token revocation is required, validate a session/version revocation signal or denylist. Choose explicitly and test it.

One-active-session:
- a new successful login revokes the previous session and creates the new session atomically.
- concurrent logins must serialize on the user row or equivalent advisory lock.
- installation ID is untrusted metadata, not proof of device identity.
- IP changes are not a sole identity signal; use risk-based step-up and recovery so legitimate mobile network changes do not lock out users.

## 8. Biometric-first Android design

- Android `BiometricPrompt` authenticates locally.
- Create device-bound key pair in Android Keystore; private key non-exportable.
- Server issues a challenge; device signs it after local biometric authorization; server verifies public key and challenge freshness.
- Enroll each new device only after full account re-authentication.
- Raw fingerprint data/templates never enter app code, network requests or backend storage.
- Password fallback and recovery remain available.
- Server account lockout and session revocation apply regardless of biometric UI success.

## 9. Contract and test strategy

Use a single OpenAPI source of truth and generate or validate Android DTOs against it. Minimum contract tests:
- OTP request success/failure, generic response, challenge handle and cooldown.
- OTP verify valid, invalid, expired, replayed and max attempts.
- Onboarding grant expired/replayed; grant consumption and account creation atomic rollback.
- Concurrent duplicate phone registration: exactly one account/session.
- Under-18, exactly-18, leap-day and timezone-boundary age cases.
- Argon2id hash/verify; no plaintext in DB/logs.
- Three wrong password attempts; lock survives process restart; concurrent failures; no lock extension; success resets counter.
- One active session under concurrent login.
- Refresh rotation; old token replay revokes family; logout revokes refresh token.
- Onboarding token rejected by normal API guards.
- Android request/response contract and no hard-coded endpoint.
- Trusted proxy spoofing, source-IP rate limits, generic errors and secret/log hygiene.

## 10. CI and release gates

- Commit a deterministic package lockfile and use `npm ci`.
- Pin Node major and PostgreSQL CI service versions.
- Run formatting/lint, typecheck, unit tests, PostgreSQL integration tests, migration checks and build.
- Add dependency audit and secret scan; handle findings rather than silently suppressing.
- Run concurrency tests against PostgreSQL, not only in-memory mocks.
- Keep production OTP provider disabled until provider is selected and explicitly approved.
- No staging/production deployment until independent security review and owner authorization.

## 11. Implementation order

1. Resolve API contract and challenge ID semantics.
2. Add protected phone identity storage, users and atomic onboarding migration/repository.
3. Add password hash and server-side age validation.
4. Add persistent five-hour lockout and login endpoint.
5. Add sessions, refresh rotation/reuse detection and logout.
6. Add OpenAPI/contract tests and Android integration.
7. Add biometric device enrollment/signature flow.
8. Complete security review, concurrency/load tests and device E2E tests.

## 12. Explicit non-goals

- No marketing, advertising, influencer work or public account launch in this phase.
- No paid OTP/SMS provider, domain, hosting, production secrets or infrastructure purchase.
- No main-branch changes, merges or production deployment without separate owner approval.
- This document is a technical design baseline, not evidence that these features are implemented.
