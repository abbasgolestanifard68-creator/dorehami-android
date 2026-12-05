# Authentication — Username, Password, Device Biometrics and Sessions

**Date:** 2026-12-05  
**Status:** Approved architecture baseline; implementation and release readiness must be evidenced separately.  
**Supersedes:** Phone/OTP-first onboarding proposals and drafts.  
**Scope:** Android client, NestJS API, PostgreSQL persistence and session security.

## 1. Product decisions

- A user creates an account with a unique username and password. A phone number is not required for registration or login.
- Different accounts may belong to the same person when each uses a distinct username.
- Date of birth is collected for server-side 18+ eligibility. It is not a login credential.
- Password authentication is always available as a fallback.
- On supported Android devices, users may enroll device-bound biometric sign-in using AndroidX BiometricPrompt and an Android Keystore key.
- Raw fingerprint/face templates remain exclusively inside the operating system. The app, backend and database never collect or transmit biometric templates.
- One active session per account is enforced server-side.
- No Production deployment, paid identity provider, external purchase or infrastructure change is authorized by this document.

## 2. Registration state machine

```text
UNAUTHENTICATED
  -> USERNAME_AND_PASSWORD_SUBMITTED
  -> AGE_AND_TERMS_VALIDATED_SERVER_SIDE
  -> ACCOUNT_CREATED
  -> USERNAME_PASSWORD_LOGIN
  -> SESSION_ISSUED
  -> OPTIONAL_DEVICE_BIOMETRIC_ENROLLMENT
  -> AUTHENTICATED
```

Failure conditions:
- Duplicate/invalid username: reject with a generic, non-enumerating response.
- Invalid password or policy violation: reject without creating an account.
- Under 18: reject based on server-side calendar-date calculation.
- Invalid/future/impossible date of birth: reject.
- Account creation failure: roll back account, terms-acceptance and audit writes atomically. Session issuance occurs in the subsequent login transaction.
- Biometric enrollment failure or unsupported hardware: preserve password login; do not block account creation.

## 3. Username and password contract

Registration request fields (current Android/NestJS contract):
- normalized username and password;
- first name and last name;
- date of birth as strict `YYYY-MM-DD` (converted from the Jalali date picker on the client);
- optional gender (`male` or `female`);
- optional Instagram handle (unique case-insensitively; ownership is not verified);
- accepted terms version (`1.0`);
- installation identifier as untrusted device metadata.

The server must:
- normalize usernames consistently and enforce a unique database constraint;
- validate password length and input size; allow password managers and Unicode;
- hash passwords with Argon2id using parameters benchmarked on the target server class;
- never store plaintext, reversible-encrypted passwords or unsalted fast hashes;
- calculate age using the configured `Asia/Tehran` business timezone and calendar-date arithmetic;
- reject client-supplied age/eligibility flags as authoritative;
- avoid returning whether a username belongs to an existing account when that would enable enumeration.

## 4. Password lockout and abuse controls

- Three consecutive incorrect password attempts trigger a five-hour account lock.
- Lock expiry is fixed when the threshold is reached; attempts during an active lock do not extend it or increment the failure counter.
- A successful password authentication resets the consecutive-failure counter.
- Persist counters and lock timestamps in PostgreSQL so restarts and multiple replicas cannot bypass them.
- Serialize concurrent failures with a row lock or atomic conditional upsert.
- Apply independent rate limits by account, source IP and device-risk bucket.
- Use generic authentication errors and avoid logging passwords, tokens or other secrets.
- OS biometric failures do not increment the server password-failure counter, but biometric success must never bypass a server-side account lock.

## 5. Device-bound biometric authentication

Enrollment:
1. Require a fully authenticated account session and recent password re-authentication.
2. Confirm strong biometric capability with AndroidX BiometricPrompt.
3. Generate a P-256 ECDSA key pair in Android Keystore.
4. Keep the private key non-exportable and require biometric authorization for signing.
5. Register the public key, key identifier, supported algorithm and installation binding with the server.
6. Store no biometric template, biometric image or biometric-derived secret on the server.

Authentication:
1. Client requests a fresh server challenge.
2. Server creates a cryptographically random challenge with a three-minute expiry and stores only its digest.
3. The challenge is bound to the account, registered public key and installation.
4. BiometricPrompt authorizes a signature operation using the Keystore private key.
5. Client signs the challenge using ES256/P-256 ECDSA and sends the signature.
6. Server validates challenge freshness, digest, account/key/installation binding and signature.
7. Server atomically consumes the challenge and issues the normal session/token response.

Security requirements:
- Maximum 10 device-login challenges per account per rolling hour.
- Challenges are single-use; replay and concurrent double-consumption must fail.
- Challenge consumption and session issuance must be transactionally safe.
- Installation IDs are metadata and are not, by themselves, proof of device identity.
- Revoke a device key when the user removes biometric login or when compromise is suspected.
- Biometric revocation invalidates all outstanding challenges for that key.
- If the OS invalidates the key after biometric enrollment changes, require password re-authentication and device re-enrollment.
- Password fallback and account recovery remain available.

## 6. Session and token lifecycle

- Access token lifetime: 15 minutes.
- Refresh/session lifetime: 30 days, subject to server-side revocation and expiry.
- Use opaque high-entropy access/refresh credentials or the explicitly approved token format; never expose database identifiers as bearer credentials.
- Store only SHA-256 digests of refresh tokens at rest.
- Enforce one active session per account with a partial unique index and transactional serialization.
- A successful new login revokes the previous active session before the new session becomes active.
- Rotate refresh tokens on every successful refresh.
- Detect reuse of a previously consumed refresh token and revoke the affected token family/session.
- Logout revokes the session and all active refresh credentials transactionally.
- Never store tokens in logs, analytics or crash reports.
- Android stores credentials using Keystore-backed encrypted storage.
- IP changes alone are not proof of account compromise; use risk-based controls and recovery to avoid locking out legitimate mobile-network changes.

## 7. Suggested persistence model

Logical records (adapt names to repository conventions):
- `users`: normalized unique username, password hash, date of birth, age verification timestamp, status and audit timestamps.
- `auth_login_attempts`: account failure counter, lock expiry and privacy-safe unknown-account buckets.
- `auth_sessions`: user, installation metadata, creation/last-seen, expiry and revocation reason.
- `auth_refresh_tokens`: token digest, family, issued/expiry/used/revoked timestamps and replacement reference.
- `auth_device_keys`: user, public key, algorithm, installation binding, creation/revocation timestamps.
- `auth_device_challenges`: challenge digest, user, key, installation, expiry and atomic consumed timestamp.
- `audit_logs`: security-relevant registration, login, lockout, device enrollment/revocation, refresh reuse and logout events.

Use foreign keys, unique constraints and indexes to enforce invariants. Never store private device keys or raw biometric data server-side.

## 8. API surface (contract to be finalized in OpenAPI)

- `POST /auth/register` — username/password registration with DOB, profile fields and terms acceptance
- `POST /auth/username/login` — username/password login
- `POST /auth/device-credentials/challenge` — authenticated device-key registration challenge
- `POST /auth/device-credentials/register` — authenticated public-key registration
- `POST /auth/device-credentials/revoke` — authenticated device-key revocation
- `POST /auth/device-login/challenge` — username-bound biometric challenge
- `POST /auth/device-login/verify` — signature verification and session issuance
- `POST /auth/session/refresh` — refresh-token rotation
- `POST /auth/session/logout` — authenticated session revocation

Legacy `/auth/otp/request` and `/auth/otp/verify` routes return HTTP 503 while no provider is configured; they are not part of the current signup flow.

The authenticated user identity must come from the verified session/token, never from a client-supplied user ID in the request body. Every endpoint must validate DTOs, apply rate limits and emit privacy-safe audit events.

## 9. Required test coverage

Registration:
- valid registration and atomic account/session creation;
- duplicate and case/normalization-equivalent usernames;
- under-18, exactly-18, leap-day, future and Tehran date-boundary cases;
- malformed date, invalid password and terms-version validation;
- rollback on session insertion failure;
- concurrent duplicate username registration: exactly one account succeeds.

Password login:
- correct password and Argon2id verification;
- three consecutive wrong attempts trigger exactly five hours;
- repeated requests during lock do not extend it;
- lock persists across process restart and multiple replicas;
- concurrent wrong attempts cannot bypass the threshold;
- successful login resets the counter;
- generic errors prevent username enumeration.

Device login:
- key enrollment requires full account authentication;
- signature verification for valid/invalid key and algorithm;
- challenge expiry, wrong account, wrong installation and wrong key;
- challenge rate limit of 10/account/rolling hour;
- atomic one-time consumption under concurrent verification;
- replay rejection;
- biometric key revocation invalidates outstanding challenges;
- password fallback works when biometric hardware is unavailable or key is invalidated.

Sessions:
- one active session under concurrent login;
- access-token expiry and refresh/session expiry;
- refresh rotation and old-token reuse detection;
- logout revocation;
- revoked sessions cannot call protected APIs;
- secrets never appear in logs or analytics.

## 10. CI, staging and release gates

- Run unit tests, PostgreSQL integration tests, migration-from-empty-database tests and Android build/tests.
- Test concurrency against PostgreSQL, not only in-memory mocks.
- Keep development, staging and Production credentials and databases separate.
- Run secret scanning, dependency review, SAST and security regression tests.
- Validate Android Keystore behavior on supported physical devices and Android versions.
- Do not enable API feature flags until HTTPS staging, isolated PostgreSQL and end-to-end tests pass.
- Do not apply live migrations or deploy Production without explicit owner approval.

## 11. Implementation status and boundaries

This document records the current approved design. It does not claim that every endpoint, biometric flow or Production control is already implemented. Existing implementation status must be established from code, tests and staging evidence.

The design supersedes older OTP-first proposals. Do not reintroduce phone-number uniqueness, SMS verification or OTP delivery as a mandatory registration dependency unless the owner explicitly changes the product decision.
