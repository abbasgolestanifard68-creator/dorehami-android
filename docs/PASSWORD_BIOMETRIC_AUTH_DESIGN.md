# Dorehami Password + Biometric-First Authentication Design

**Status:** Approved product direction; design baseline for the next NestJS and Android implementation slice.  
**Related requirement:** [Issue #24](https://github.com/abbasgolestanifard68-creator/dorehami-android/issues/24)  
**Parent implementation track:** [OTP Auth Pilot PR #23](https://github.com/abbasgolestanifard68-creator/dorehami-android/pull/23)

## 1. Product flow

### First registration
1. The user submits their Iranian mobile number.
2. The user verifies phone ownership through the OTP challenge flow.
3. The server issues a short-lived, single-use onboarding grant scoped only to account completion.
4. The user creates a password and completes the required profile fields.
5. The server validates the password policy and age eligibility (18+) and atomically consumes the grant while creating the account and verified phone identity.
6. After account creation, Android offers fingerprint sign-in enrollment on the current device. Enrollment is optional; unsupported devices continue with password sign-in.

### Subsequent sign-in
1. If this device has an enrolled biometric-bound credential, the app offers fingerprint first.
2. Android `BiometricPrompt` authenticates the user locally and authorizes use of a device-bound key in Android Keystore.
3. The key authorizes a request using a revocable device credential; the server validates the credential, device registration, account status, session status, and lockout state before issuing or refreshing a session.
4. If biometrics are unavailable, cancelled, or OS-locked, the user can choose password sign-in.
5. A new device must authenticate with password (and phone verification when risk policy requires it), then enroll its own device-bound biometric credential.

## 2. Password handling

- Passwords are verified only by the server.
- Store only a password hash, never plaintext or reversible encryption.
- Preferred algorithm: Argon2id with reviewed parameters and per-password random salt. If the deployment/runtime cannot support Argon2id, document and security-review a suitable memory-hard alternative before implementation.
- Enforce a reasonable minimum length, allow long passphrases, reject common/compromised passwords where a suitable local policy is available, and never silently truncate.
- Never log passwords, password hashes, OTP values, onboarding grants, refresh tokens, or device private-key material.
- Password reset requires a separately verified recovery flow and must revoke existing device credentials/sessions as defined by policy.

## 3. Biometric boundary and Android implementation

- Use AndroidX BiometricPrompt and Android Keystore; use a hardware-backed key when the device supports it.
- Dorehami must not collect, transmit, inspect, or store fingerprint images/templates or raw biometric data. Android's operating system owns biometric enrollment and matching.
- Biometric success is a local authorization signal only; it is not, by itself, proof to the backend that the account is authenticated.
- Generate a per-installation asymmetric key pair in Android Keystore. Require user authentication for private-key use, with the intended biometric/device-credential policy explicitly configured.
- Register the public key with the server only after the user has authenticated through the normal account flow. Bind the key to a server-issued device record and a revocable credential.
- Use a server challenge/nonce and signature proof to prevent replay. The server validates signature, nonce expiry/one-time use, device status, credential revocation, account lockout, and session policy.
- Private keys remain non-exportable in Keystore. Never store a reusable bearer token as the sole biometric security mechanism.
- Biometric enrollment is per device. Device removal, password reset/recovery, suspicious activity, and explicit logout/revocation must invalidate the corresponding server credential as appropriate.
- If biometric hardware or enrollment is unavailable, registration and account access remain available through password authentication.

## 4. Three incorrect passwords → five-hour lockout

The owner's explicit rule applies to **three consecutive incorrect password submissions**:

- Count failures server-side and persist them in PostgreSQL.
- On the third consecutive incorrect password, set `locked_until = now() + interval '5 hours'`.
- During the lock, reject password sign-in and biometric/device-credential sign-in. A local biometric success must never bypass a server-side account lock.
- Failed biometric matches handled by Android BiometricPrompt are not password submissions and do not increment the server password-failure counter.
- A successful server-authenticated sign-in resets the consecutive password-failure counter.
- Requests during an active lock must not extend the original lock expiry.
- Apply failure increments and lock creation atomically under concurrent requests.
- Persist an audit event for failed password attempts, lock creation, lock expiry, recovery, and administrative intervention. Never store raw secrets in audit logs.
- Apply source-IP/device throttling and alerting as additional abuse controls. Do not silently weaken the explicit three-attempt/five-hour rule.
- Recovery during a lock requires a verified support/recovery process and audit trail; there is no client-side bypass.

## 5. Target API sequence (not yet implemented)

| Endpoint | Purpose | Security boundary |
|---|---|---|
| `POST /auth/otp/request` | Request phone verification | Generic response, server-side quotas |
| `POST /auth/otp/verify` | Verify OTP and issue onboarding grant | Single-use, short-lived grant |
| `POST /auth/onboarding/complete` | Consume grant, set password, create account | One transaction; unique verified phone; server-side 18+ |
| `POST /auth/login/password` | Password sign-in | Persistent three-failure/five-hour lockout |
| `POST /auth/devices/biometric/enroll` | Register public key for an authenticated device | Authenticated session; proof of key possession |
| `POST /auth/devices/biometric/challenge` | Issue one-time nonce | Rate-limited, short expiry |
| `POST /auth/devices/biometric/verify` | Verify signed nonce and device credential | Server-side account/session/lock checks |
| `POST /auth/session/refresh` | Rotate refresh credential | Rotation, reuse detection, revocation |
| `POST /auth/logout` | Revoke active session/device credential as requested | Server-side revocation |

These are target routes, not claims about existing runtime behavior. The OTP pilot currently implements only the OTP request/verify slice and onboarding-grant issuance/consumption primitives.

## 6. Required persistence model (target)

- `users`: account identity, password hash, birth date/age-eligibility evidence, status and timestamps.
- `verified_phone_identities`: unique keyed phone identity linked to one user; never allow duplicate verified ownership.
- `auth_failures`: account-scoped consecutive password-failure count and `locked_until`; atomically updated.
- `auth_devices`: device record, public key, credential status, enrollment/revocation timestamps and audit metadata.
- `sessions`: one active session per user, status, expiry, device reference and revocation timestamps.
- `refresh_tokens`: hashed token material, family, rotation and reuse-detection state.
- `auth_audit_events`: structured security events with minimal, non-secret metadata.

Exact schema and indexes must be reviewed before migrations are added. Do not persist raw phone/IP values unnecessarily; use keyed identifiers where correlation is required.

## 7. Acceptance gates

### Backend
- [ ] Onboarding grant can be consumed only once and in the same transaction as account creation.
- [ ] A verified phone identity is unique across accounts.
- [ ] Server-side age restriction is enforced.
- [ ] Password hash/verify tests pass; plaintext password is never persisted.
- [ ] Three consecutive incorrect passwords create a five-hour lock.
- [ ] Lockout is atomic, persistent across restarts/instances, and not extended by requests during the lock.
- [ ] Correct password or biometric proof cannot bypass an active server lock.
- [ ] Successful server-authenticated sign-in resets the failure counter.
- [ ] Sessions, refresh rotation/reuse detection, logout revocation and one-active-session policy are enforced.
- [ ] Biometric nonce is one-time, short-lived and replay-resistant.
- [ ] Device credential revocation is enforced server-side.

### Android
- [ ] Registration includes password creation after phone verification.
- [ ] Biometric enrollment is offered after successful account creation and is optional.
- [ ] Fingerprint is the preferred sign-in path on supported, enrolled devices.
- [ ] Password fallback works when biometrics are unavailable, cancelled or OS-locked.
- [ ] Keystore private key is non-exportable and protected by OS user authentication.
- [ ] No raw biometric data is accessed or transmitted by Dorehami.
- [ ] New devices require normal account authentication before biometric enrollment.
- [ ] Existing app features and navigation are not removed or regressed.

### Security and QA
- [ ] Test simultaneous incorrect-password requests and exact lock boundary timestamps.
- [ ] Test lock persistence across multiple service instances and process restart.
- [ ] Test biometric replay, expired nonce, revoked device, removed device and active account lock.
- [ ] Test account recovery, password reset, session revocation and support intervention.
- [ ] Run independent security review and Android device tests before any staging approval.

## 8. Scope and release constraints

- Approved backend remains NestJS + TypeScript; do not replace it with the legacy Fastify prototype.
- The current OTP delivery provider remains disabled until separately approved.
- No production secrets, paid provider, domain, hosting, production deployment, or release signing are authorized by this design.
- Keep all work on feature branches and draft PRs. Do not merge to `main` without explicit owner approval.
- This document records the approved target behavior; all unchecked acceptance gates remain unimplemented until code and test evidence exist.
