# Password authentication and session lifecycle foundation

Status (2026-12-01): Argon2id password hashing, transactional five-hour lockout, one-time onboarding-grant password setup, password login, database-backed access-token validation, refresh rotation and logout endpoints are implemented on isolated PR #30. Latest verified Backend CI on commit `48621454ea844edad53842ba29cc7a194e90a4a5` passed typecheck, all 34 tests, migrations 001–004/idempotency and NestJS production build; Android debug build passed on the same commit. The password-setup grant issuer remains intentionally disabled until the approved phone-verification flow is integrated. Device challenge, Android Keystore and end-to-end device authentication remain unimplemented.

## Owner decisions
- SMS delivery is paused for the current phase.
- No replacement verification channel is approved.
- Real account onboarding must continue to require verified phone ownership. Do not mark an unverified phone as verified or expose an alternate public signup path.
- No production deployment, external paid service, or merge to main is authorized.

## Database migration 003
- Adds nullable `users.password_hash` and `password_changed_at`. Nullable supports existing accounts during staged migration; the API must reject password login until a hash is set.
- Adds `auth_login_state` with a persistent consecutive-failure counter and lock expiry.
- Adds device public-key registrations. Private keys must remain in Android Keystore; the server stores only public keys.
- Adds session authentication method and optional device credential reference.

## Required transactional login algorithm
1. Begin transaction.
2. Select the user row FOR UPDATE, then select/create the user's auth_login_state row FOR UPDATE. Ensure a consistent lock order in every auth path.
3. If `locked_until > now()`, return a generic locked response with remaining duration; do not increment failures or extend the lock.
4. Verify Argon2id password hash using constant-time library behavior. Never reveal whether phone/account exists.
5. On incorrect password, increment the counter atomically. When the third consecutive failure occurs, set `locked_until = now() + interval '5 hours'` and reset the visible counter to zero (the lock timestamp represents the threshold). Commit before returning generic failure/locked response.
6. On success, clear failure count and lock timestamp.
7. Revoke any expired, non-revoked session for the account before creating a new one. This is required because the existing partial unique index predicates only on `revoked_at IS NULL` and cannot use a volatile `now()` predicate.
8. Enforce one active session; issue short-lived access credentials and a cryptographically random refresh token. Persist only token hashes. Return plaintext tokens only once over TLS.
9. Commit.

## Biometric/device login
- Android biometric prompt is only a local authorization gate.
- Generate an asymmetric ES256 key pair in Android Keystore after local biometric authorization; the private key is non-exportable.
- Register the public key only after the account has completed an approved verification/onboarding flow.
- Server issues a short-lived, single-use nonce; Android signs a canonical challenge containing nonce, account, installation and expiry. Server verifies signature and consumes nonce atomically.
- Apply account lockout to server-authenticated device-signature login too. OS-local biometric failures are not password failures. During a server lock, device signature must not bypass the lock.
- Revoke device credential on logout-all, device removal, suspected compromise, or account recovery as policy dictates.

## Required tests before runtime acceptance
- Three sequential wrong passwords create exactly five hours of lockout.
- Concurrent wrong-password requests cannot lose increments or bypass the threshold.
- Requests during lock do not extend expiry.
- Restart does not clear lock state.
- Exact expiry boundary permits authentication.
- Successful login resets failures.
- Expired non-revoked session is revoked before new session insert.
- Concurrent logins yield at most one active session.
- Refresh rotation, reuse detection and logout revocation work.
- A device signature cannot bypass account lockout.
- Test fakes cannot be enabled outside automated test configuration.

## Known limitation
The HTTP password setup/login, access-token guard, refresh and logout routes now exist. Password setup accepts only a short-lived, single-use grant bound to the same installation; the API does not issue grants. A future trusted OTP verification flow must create the grant only after verified phone ownership and server-side age eligibility. OTP delivery and verification remain disabled, so users cannot currently obtain a grant or complete real onboarding. Device challenge nonce persistence, device-signature verification, Android Keystore integration, device enrollment/revocation, broader device-level E2E tests and independent security review remain required. Do not describe password or biometric login as operational in the user-facing app yet.


## Implemented code slice (PR #30)
- `PasswordLockoutService.verifyAttempt` locks the active user row and then the per-user login-state row inside one PostgreSQL transaction.
- It checks an active lock before invoking the server-side `PasswordHasherService`; requests during lock return the original expiry without extending it.
- Exactly the third sequential invalid password creates a five-hour lock; an expired lock starts a fresh failure sequence.
- Successful password verification resets the consecutive-failure state and writes an audit event.
- The service is registered in the NestJS AuthModule but no public password-login endpoint is enabled yet.
- Integration tests cover the three-failure threshold, concurrent requests, no lock extension, success reset and expiry restart. CI must pass before these are accepted.
- PasswordHasherService uses Argon2id (19 MiB memory, 2 iterations, parallelism 1, 32-byte output) and salted hashes; malformed hashes fail closed.
- PasswordLockoutService calls the server-side hasher directly; no client-supplied verifier callback exists.


## Session lifecycle implementation (PR #30)
- SessionService creates sessions only for active users with verified phone and age fields present.
- Access tokens expire after 15 minutes; refresh/session lifetime is 30 days. Both are cryptographically random opaque values and only SHA-256 digests are stored.
- Enforces one non-revoked session per user. Expired non-revoked sessions and their refresh records are revoked before a replacement session is inserted.
- Refresh rotates the refresh token, marks the previous token as replaced, and updates the session's access-token digest.
- Reuse of a rotated refresh token revokes the complete refresh-token family and its session, with an audit event.
- Logout revokes the session and its refresh credentials.
- Expiry comparisons use PostgreSQL's clock to avoid application/database clock skew.
- No HTTP login/refresh/logout endpoints or access-token guard are exposed yet; these services are internal foundations pending integration and security review.


## Verification record — 2026-12-01
- Latest verified source commit: `c1ed7e3373c86bbe11ff7364d93a3c6d3d7ddec5`.
- Backend CI: PASS — [run 46729387437](https://github.com/abbasgolestanifard68-creator/dorehami-android/actions/runs/46729387437).
- Backend checks: clean reproducible npm installation, migrations 001/002/003/004 applied twice, schema verification, TypeScript typecheck, **34 tests passed / 0 failed**, and NestJS production build.
- Android CI: PASS — [run 46729371864](https://github.com/abbasgolestanifard68-creator/dorehami-android/actions/runs/46729371864). Debug APK artifact `dorehami-debug-apk`, 8,792,883 bytes, retained until 2027-03-01. It is not a signed release APK and has not yet been accepted by a physical-device installation test.
- Android auth client targets backend password-login, refresh and server-side logout routes. Registration is paused until a trusted phone-verification flow is active.
- Reproducible dependency lockfile `backend/package-lock.json` is committed on this isolated branch and includes `argon2@0.44.0`.
- PR #30 remains open, Draft, unmerged; base is `codex/nestjs-backend-foundation-2026-11-30`. No changes were made to the feature base branch or Production.
- SMS/OTP delivery and verification remain disabled. The API does not expose a grant-issuance endpoint; only a future trusted phone-verification flow may create password-setup grants.


## Android Keystore biometric signing foundation — 2026-12-01
- Added a P-256 ECDSA signing key manager backed by Android Keystore. Private key material is non-exportable and requires strong biometric authentication for each signing operation.
- Added a BiometricPrompt wrapper that signs only a server-provided challenge after successful biometric authentication; the class does not treat local biometric success as a server login.
- Key is invalidated when biometric enrollment changes. Unsupported biometric hardware/authenticators fail closed.
- Persisted installation UUID now survives logout; logout clears credentials without silently changing the device identity.
- This is a client-side cryptographic foundation only. Server challenge issuance, public-key registration, signature verification, biometric-login session issuance and physical-device validation remain pending. No biometric login is exposed in the UI yet.


## Device public-key registration API — 2026-12-01
- Added migration 005 for short-lived, session-bound, one-time device registration challenges. Only challenge digests are persisted.
- Authenticated endpoints issue a five-minute challenge only when the current active session installation ID matches the request.
- Device registration accepts the Android Keystore X.509 SPKI public key and an ECDSA-SHA256 signature. Backend enforces P-256 (prime256v1), verifies proof of private-key possession, consumes the challenge atomically, and stores only the public key.
- Replays, mismatched sessions/installations, expired challenges, malformed keys and non-P-256 keys fail closed.
- The API registers a device credential only. It does not yet issue biometric-login sessions. Password authentication remains the only session-creation path until a separately reviewed device-login protocol is complete.
- Backend CI now checks the new challenge and device-credential tables and includes unit/integration coverage for signature verification, installation binding and one-time challenge use.
