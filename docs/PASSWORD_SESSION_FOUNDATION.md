# CURRENT MAINLINE RECONCILIATION — 2026-12-26

This section is authoritative for the current `main` branch and supersedes older status notes and owner-decision snapshots later in this historical document wherever they conflict.

## Current approved account model (verified against main)

- Registration and sign-in use a unique username and password. Phone number ownership verification and SMS/OTP are **not** required for the current account model; legacy OTP endpoints return HTTP 410.
- Registration requires an ISO date of birth and the backend enforces the 18+ rule using the Asia/Tehran calendar date. The successful registration transaction sets `age_verified_at`; this field represents the current server-side age eligibility check, not phone verification.
- Passwords are hashed server-side with Argon2id. Password login uses the persistent per-account failure counter and five-hour lockout.
- The current routes include `POST /auth/register`, `POST /auth/username/login`, authenticated device-credential routes, refresh, and logout. The old phone-based `/auth/password/login`, `/auth/otp/request`, `/auth/otp/verify`, and `/auth/password/setup` paths are retired.
- `SessionService.create` requires an active account with `age_verified_at`; it does not require `phone_verified_at`. It enforces one non-revoked session per account, 15-minute access-token expiry, 30-day refresh/session lifetime, hashed token persistence, and account-lock checks.
- `AccessTokenGuard` authenticates protected requests against the stored access-token digest and active session.
- Device-signature login uses a registered P-256 credential and server challenge; it remains optional and does not replace password login.
- Current implementation is code in the repository, not evidence of a deployed or reachable Staging/Production service. Do not infer live operation from route presence or a configured API URL.

## Reconciled interpretation

Older notes below that say real onboarding must require verified phone ownership, that public username/password registration is prohibited, or that password-login/access-token/refresh/logout HTTP routes do not exist describe earlier project stages. They are retained as historical records only and are superseded by the current mainline account model above. Any new change to this model requires a fresh explicit owner decision.

---

# Password authentication and session lifecycle foundation

Status (2026-12-02): Password hashing, transactional five-hour lockout, password login, one-active-session enforcement, refresh rotation and logout are implemented on isolated PR #30. Android Keystore P-256 key enrollment and the backend device-signature login challenge/verification/session path are now implemented as separate foundations. The new server path is not yet validated by a fresh CI run or connected to the Android login UI; do not describe biometric login as operational. The password-setup grant issuer and OTP delivery remain disabled until a trusted phone-verification flow is approved and integrated.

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
- Apply account lockout to server-authenticated device-signature login too. Session issuance checks the persistent lock row while holding the user row lock, so a device signature cannot race past the five-hour lock. OS-local biometric failures are not password failures.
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
The HTTP password setup/login, access-token guard, refresh and logout routes exist. Password setup accepts only a short-lived, single-use grant bound to the same installation; the API does not issue grants. A future trusted OTP verification flow must create the grant only after verified phone ownership and server-side age eligibility. OTP delivery and verification remain disabled, so users cannot currently obtain a grant or complete real onboarding. Device-signature server endpoints and Android Keystore signing primitives now exist, but Android API integration, biometric UI wiring, credential revocation flows, broader PostgreSQL E2E coverage, fresh CI validation, physical-device testing and independent security review remain required. Do not describe password or biometric login as operational in the user-facing app yet.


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


## Device-signature login implementation — 2026-12-02 (PR #30, CI pending)
- Migration 006 extends the one-time challenge table: registration challenges remain session-bound; device-login challenges are bound to an active credential and installation. Login challenges expire after three minutes; only SHA-256 challenge digests are stored.
- `POST /auth/device-login/challenge` accepts E.164 phone + installation ID and always returns the same response shape, including for unknown/unverified accounts or installations without an active credential. Only eligible registered credentials receive a persisted challenge.
- `POST /auth/device-login/verify` consumes the challenge atomically before verifying an ES256/P-256 ECDSA-SHA256 signature. Expired, replayed, wrong-installation, revoked-key, malformed and invalid-signature attempts fail closed with a generic error.
- A valid proof is not itself a session. The service then invokes the normal SessionService, which re-checks active account, phone/age verification, the one-active-session rule and the persistent five-hour account lock before creating a session with `auth_method='device_signature'` and its credential ID.
- The lock check and session creation share the user-row transaction lock used by password lockout, preventing device-signature login from racing around an active account lock. Successful server authentication clears consecutive password failures; OS biometric failures remain outside the password-failure counter.
- Audit events cover challenge issuance, rejected signatures, verified proofs, device-login attempts blocked by account lock and session creation.
- Registration re-checks the authenticated session inside its transaction, preventing a challenge from being registered after concurrent logout.
- Added cryptographic unit coverage for PEM-backed public-key verification and PostgreSQL integration coverage for registration, challenge replay, device-login session issuance and account-lockout enforcement.
- Remaining: fresh CI must pass before acceptance; connect Android BiometricPrompt + Keystore to these API routes, add device-credential revocation/recovery policy and tests, then perform physical-device validation. SMS remains paused, no OTP grant issuer exists, and no Production deployment or merge is authorized.


## Verification record — 2026-12-02
- Device-signature backend implementation verified on commit `d5297b233f9e237fb9c797a7c94aa442dc199742`.
- Backend CI: PASS — [run 46849679571](https://github.com/abbasgolestanifard68-creator/dorehami-android/actions/runs/46849679571).
- Reproducible dependency install: PASS.
- PostgreSQL migrations 001–006 applied twice: PASS; identity/auth schema check: PASS.
- TypeScript typecheck: PASS.
- Unit + PostgreSQL integration test suite: **40 passed, 0 failed, 0 skipped**.
- NestJS production build: PASS.
- Android CI was not rerun because this stage changed backend code and documentation only; the previously green Android build remains the latest Android build evidence.
- This is backend CI evidence only. Android biometric API wiring, physical-device testing, OTP provider integration, and independent security review remain open.


## Android biometric API integration — 2026-12-02
- LoginScreen now offers password login as the fallback and displays device-signature login when a local Android Keystore key exists and BIOMETRIC_STRONG is available.
- After successful password login, the user is offered optional biometric enrollment. The app obtains the authenticated registration challenge, requests BiometricPrompt authorization, signs the exact server challenge with the Keystore P-256 key, and registers the public key.
- Later biometric sign-in requests the generic device-login challenge, uses BiometricPrompt to authorize the key operation, submits the signature and installation binding, and stores the server-issued access/refresh tokens using the existing encrypted SessionStore.
- Cancelling or failing enrollment does not block password login. Unregistered keys are discarded. A permanently invalidated key is deleted so the next password-authenticated login can offer re-enrollment.
- No fingerprint template/image or biometric secret is collected or transmitted. The private key remains non-exportable in Android Keystore.
- Android CI: PASS — [run 46850615967](https://github.com/abbasgolestanifard68-creator/dorehami-android/actions/runs/46850615967). Debug APK artifact ID `15588906212`, size 9,636,123 bytes, SHA-256 `ad9af811d4761d1ac6d07a37e865cb0665012eb4bb3f2bc711c65895479bfd24`, retained until 2027-03-02. It is an unsigned/debug test artifact, not a release build.
- Backend CI also passed after the Android changes: [run 46850616029](https://github.com/abbasgolestanifard68-creator/dorehami-android/actions/runs/46850616029).
- Still required: physical-device enrollment/login/logout/reinstall/biometric-enrollment-change tests, credential removal/recovery flow, trusted phone verification before real-user onboarding, and independent security review. Do not claim production readiness.


## Device credential revocation — 2026-12-02
- Added authenticated `POST /auth/device-credentials/revoke`, restricted to the active session's own installation ID. It marks that installation's public-key credential revoked and records `auth.device.credential_revoked` with reason `user_removed`.
- Revocation does not terminate the current ordinary app session; it disables future biometric/device-signature login from that installation. The user can continue with the active session and password fallback.
- Device login verification now acquires database locks in the shared order user → credential → challenge. Revocation uses user → session → credential. This serializes revocation against proof verification and avoids the prior mixed-order row-lock pattern.
- PostgreSQL integration coverage checks wrong-installation rejection, successful revocation, and that a revoked credential cannot receive a usable login challenge.
- The endpoint is implemented; the in-app profile/settings control to invoke it remains a follow-up. No remote admin revocation UI is claimed.


## Final verification — 2026-12-02, device revocation + profile control
- Backend CI: PASS — [run 46851804219](https://github.com/abbasgolestanifard68-creator/dorehami-android/actions/runs/46851804219). Migrations 001–006 applied twice, typecheck passed, **40 tests passed / 0 failed**, and NestJS production build passed.
- Android CI: PASS — [run 46851804224](https://github.com/abbasgolestanifard68-creator/dorehami-android/actions/runs/46851804224). Debug APK artifact ID `15589337006`, size 9,640,418 bytes, SHA-256 `7255e31659d63dda8f657f08c2c124d0b296f454dfb85af6953cebfc3079a2e3`, retained until 2027-03-02. Debug/unsigned only.
- Profile tab now offers removal of the current installation's biometric credential. The app calls the authenticated revocation endpoint and deletes the local Keystore key only after server confirmation.
- Credential revocation consumes all outstanding device-login challenges for that credential. Re-enrollment also invalidates older outstanding device-login challenges for the installation.
- PR head at this verification: `9aba718d69cec63012e7ffe619e4459594701ac9`. CI was run against this code commit; a later documentation-only commit may update the PR head without changing runtime code.
- No physical Android device was available for end-to-end testing. Trusted phone verification, live onboarding, real-user biometric acceptance, and independent security review remain open.
