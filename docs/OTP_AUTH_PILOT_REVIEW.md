# Dorehami OTP Authentication Pilot — Baseline Review

**Date:** 2026-11-30  
**Branch:** `codex/otp-auth-pilot-2026-11-30` (created from `main`)  
**Scope:** OTP pilot baseline plus NestJS challenge implementation  
**Status:** Phase 0 complete; Phase 1 OTP challenge slice implemented; CI evidence pending

## Executive result

The current repository does not yet contain a production-ready OTP authentication backend. The Android OTP flow exists only on a separate draft branch, and the old backend prototype is Fastify/password-based rather than the approved NestJS + TypeScript architecture. A NestJS OTP challenge slice has now been implemented on this isolated pilot branch; it is not production-ready and must not be promoted without CI, integration and security evidence.

## Evidence reviewed

- Main branch tree at commit `785092501de2df61cad88cb2cd3d084821c442af`.
- Android OTP client branch: `codex/android-otp-client-2026-11-30`, head `3a9bdd78cb4ee253a1039fb9c2b6eade56a59948`.
- OTP API contract branch: `codex/otp-api-contract-2026-11-30`, head `99c68913c08e9a6d7f4929d329fea49a522c4556`.
- Backend prototype branch: `claude/backend-foundation`, base commit `2699a4553ad72e11b9978bee0e0140d2aa66b6dc`.
- Existing PRs #13, #14, #16, #21 and #22 are open Draft PRs at the time of this review; none is treated as merged into `main`.

## Baseline findings

### Android OTP client (draft branch only)

Files reviewed:
- `app/src/main/kotlin/ir/dorehami/app/ui/AuthScreens.kt`
- `app/src/main/kotlin/ir/dorehami/app/net/Api.kt`
- `app/src/main/kotlin/ir/dorehami/app/data/SessionStore.kt`
- `app/src/main/kotlin/ir/dorehami/app/data/TokenCrypto.kt`
- `app/src/main/kotlin/ir/dorehami/app/Config.kt`
- `app/src/main/kotlin/ir/dorehami/app/util/Validators.kt`

Positive findings:
- Normalizes Iranian mobile numbers to E.164 on the client.
- Supports Persian and Arabic numerals in OTP input.
- Sends an installation UUID with verification.
- Keeps access/refresh tokens encrypted using AES-GCM with an Android Keystore key.
- Closes HTTP connections and applies connect/read timeouts.
- Has basic validator unit tests.

Blocking gaps:
1. `Config.API_BASE` is hard-coded to `https://api.dorehami405.ir`; a real reachable, owned, TLS-configured API has not been verified. This value must be environment/build-config driven and must not be represented as operational.
2. The Android branch is not merged into `main`; main still uses the older password-based flow.
3. No real OTP provider is configured; a UI flow is not proof that a code is sent.
4. No backend implementation exists on `main` for `/auth/otp/request`, `/auth/otp/verify`, or `/auth/profile/complete`.
5. Registration allows `gender=unspecified` in the client/contract; the old Fastify prototype's schema/database only accepts `male|female`. The new target schema must preserve the product's unspecified option.
6. App version is hard-coded in the request; it should be sourced from package metadata.
7. Error mapping and profile-completion/session semantics require contract tests against the backend.
8. Installation UUID is a client identifier, not proof of device integrity or a cryptographic device identity.

### Backend prototype (not the approved target)

The branch `claude/backend-foundation` contains a Fastify backend:
- Password-based `/auth/register` and `/auth/login`.
- Existing users are created with a password hash.
- Refresh-token rotation and family reuse detection exist.
- PostgreSQL integration tests exist.

It is not the selected architecture and must not be treated as the OTP implementation:
- Approved backend target is NestJS + TypeScript.
- No OTP challenge/provider implementation was found.
- No verified-phone state or OTP lifecycle was found.
- No enforced single active session model was found.
- Existing schema requires password and does not model profile-incomplete onboarding.
- Existing prototype's CI success validates that prototype only; it does not approve architecture or production readiness.

### API contract (draft document)

The contract at `docs/API_CONTRACT.md` on PR #13 is a useful starting point. It defines OTP request/verify, profile completion, refresh rotation, logout, age restriction, one active session, app version policy, and standard errors.

It remains a target contract, not implemented behavior. It needs a contract clarification for:
- Existing account vs new account behavior after OTP verification.
- Profile-incomplete onboarding token scope and expiry.
- Atomic creation of verified phone identity and user profile.
- Single-active-session conflict/recovery UX.
- Challenge rate limits and resend semantics.
- OTP delivery failure behavior and provider outages.
- Exact response schema and HTTP status codes for each failure case.

## ECC methods selected for this pilot

Only method guidance is being adopted, not Claude-specific hooks or runtime assumptions:
- `api-design`: REST resources, status codes, error envelope and contract consistency.
- `security-review`: secrets, input validation, upload and authentication threat review.
- `tdd-workflow`: RED/GREEN/REFACTOR with a traceable test-to-requirement map.
- `verification-loop`: build, typecheck, lint, tests, security scan, diff review and separate target acceptance.
- `postgres-patterns`: constraints, indexes, transactions and migration review.
- `kotlin-testing`: test-first concepts only; its Kotest/MockK/Kover examples must not be copied blindly because the current Android project uses JUnit 4 and its Gradle setup.

ECC source revision reviewed: `4adeee6732a12d1540f49a4d50a38ce8c97f9a53`. Upstream content must be rechecked at the pinned revision before any asset is copied. No upstream scripts, hooks, plugins or packages are installed by this review.

## Security architecture required before implementation

1. OTP values are generated with a cryptographically secure RNG, stored only as a keyed hash, never logged, never returned by API, and never written to analytics.
2. OTP challenge must be short-lived, single-use, attempt-limited, resend-cooled-down, and invalidated after successful verification or delivery failure.
3. Rate limits must be enforced server-side and survive process restarts (PostgreSQL/Redis-backed); in-memory-only limits are insufficient for production.
4. Phone verification must be atomic with identity creation/linking; a unique constraint must prevent duplicate verified phone identities.
5. Onboarding credentials must be purpose-limited and short-lived; they cannot access normal application APIs.
6. Access tokens must be short-lived and tied to a server-side session ID. Every protected request must reject revoked/expired sessions.
7. Refresh tokens must be random, stored hashed, rotated atomically, and have family reuse detection.
8. A partial unique index or equivalent transaction lock must enforce one active session per account.
9. Logout must revoke the active session and its refresh-token family.
10. Age 18+ must be calculated server-side from a validated birth date; client validation is UX only.
11. Phone enumeration must be minimized; request responses should be indistinguishable where feasible.
12. Provider credentials and signing secrets belong only in secure environment configuration, never Git, PR text, logs or handoff files.
13. IP address is a risk/audit signal, not a hard identity factor; mobile carrier NAT and changing IPs make strict IP lockout unsafe without a recovery design.
14. VPN/proxy detection is probabilistic and must not be described as guaranteed.
15. Production provider integration, real SMS/Bale spend, DNS, domain, server, or hosting setup is outside this pilot's permission and requires separate explicit approval.

## Execution phases

### Phase 0 — Baseline review
- Completed: source branches and contracts inspected.
- Completed: architecture mismatch and integration blockers recorded.

### Phase 1 — NestJS OTP challenge slice (partially implemented)
- Completed: NestJS 11 / TypeScript scaffold on this dedicated branch.
- Completed: provider/repository interfaces; real delivery remains deliberately disabled.
- Completed: PostgreSQL migrations for OTP challenges, persistent rate limits and onboarding grants.
- Completed: configuration validation, fail-closed delivery, OTP HMAC, expiry, attempt limit, resend cooldown, persistent PostgreSQL request/verify quotas, one-time onboarding grant issuance and retention cleanup SQL.
- Completed: unit and PostgreSQL integration test source plus a Node 24 CI workflow.
- Pending: inspect a successful CI run, run local verification if available, and resolve any failures before review-ready status.
- No real delivery provider or production credentials.

### Phase 2 — TDD implementation
- Implement OTP request/verify with injectable test provider.
- Implement single-active-session and refresh rotation.
- Implement onboarding token and server-side age validation.
- Add unit, integration, API contract and security tests.

### Phase 3 — Android contract integration
- Reconcile the Android OTP client against the actual NestJS API.
- Replace hard-coded API base URL with safe build configuration.
- Add client tests for request/verify/profile completion/session failure.
- Keep existing app features and navigation intact.

### Phase 4 — Verification and review
- CI: build, typecheck, lint, tests, PostgreSQL integration tests, dependency/security review.
- Independent Backend, Security, Database, Android and QA review lanes.
- Fix all critical/high findings before marking review-ready.
- No production deployment.

## Delegation honesty / runtime constraint

The 100-agent Eve hierarchy is defined in the repository, but its Vercel project/GitHub integration and AI Gateway runtime are not yet deployed and authenticated. Therefore this review is a central-coordinator review using the mapped specialist workstreams and ECC checklists; it does **not** claim that 100 remote agents were actually dispatched. Once the Vercel runtime is available, the same work can be delegated and evaluated through the real hierarchy.

## Current decision

Proceed with a NestJS OTP pilot on a branch based on `main`. Do not reuse the Fastify password-auth implementation as the target backend. Do not merge any draft PR, change `main`, provision paid infrastructure, connect an OTP provider, or deploy Production as part of this phase.


## Agent runtime status — checked during this pilot

A read-only Vercel check during this work found:
- Team: `Dorehami` (Hobby).
- Project: `dorehami-agent-platform` exists.
- Latest preview deployment: `READY` on branch `codex/dorehami-agent-organization-2026-11-30`.
- Preview URL: https://dorehami-agent-platform-3bjk1c0b9-dorehami.vercel.app
- Preview has Vercel SSO protection enabled; it is not publicly open.
- Project `live` flag is false.
- The deployment record marked as the project's production deployment is `CANCELED`; it is not an active Production deployment.
- No project environment variables were listed at the time of this check.
- Vercel Agent Runs observability returned zero runs in the previous 24 hours for the preview environment.

Interpretation:
- The agent platform has a successful Preview build, but there is no evidence yet of a successful live Eve agent invocation or AI Gateway authentication.
- Do not claim that the 100-agent network has been runtime-tested or is actively delegating.
- Before a controlled agent invocation, verify OIDC/AI Gateway auth and define a safe, read-only test prompt. Keep Production deployments disabled by practice and do not push to `main`.


## Phase 1 implementation update — 2026-11-30

A first NestJS OTP vertical slice has now been added under `auth-service/` on this same pilot branch:

- NestJS 11 / TypeScript service scaffold targeting Node.js 24.
- OTP generation via Node.js `crypto.randomInt`; six-digit values are never returned by the API.
- HMAC-SHA256 challenge digest with a minimum 32-character secret and timing-safe comparison.
- PostgreSQL challenge repository and initial migration.
- Atomic PostgreSQL advisory lock around per-phone challenge creation and resend cooldown.
- Attempt counting, expiry, invalidation on delivery failure, and conditional single-use consumption.
- Delivery provider abstraction with a deliberately disabled adapter; no external provider can send real messages.
- Basic unit tests plus a PostgreSQL integration test and a dedicated CI workflow.

### Verification status

- Files are committed to `codex/otp-auth-pilot-2026-11-30`.
- The new workflow is present at `.github/workflows/otp-auth.yml`.
- A successful CI run has **not yet been verified** for this new workflow. Do not treat the code as tested until the GitHub Actions run is green.
- This environment could not clone the repository or run npm install locally; no local build/test success is claimed.
- The repository does not yet have a committed package lockfile; dependency reproducibility is an open follow-up.

### Explicitly incomplete

This slice is not production-ready and does not complete the full acceptance matrix. Remaining work includes Redis-backed adaptive abuse controls, trusted proxy configuration, atomic verified-phone identity linking, server-side 18+ validation, session and refresh-token lifecycle, logout revocation, mandatory app-version policy, safe security audit events, OpenAPI/Android contract tests, and additional concurrency/security testing. PostgreSQL fixed-window request and verification quotas are now implemented in this pilot. The disabled delivery adapter must remain disabled until a separately approved provider and credentials are configured.

No production secrets, provider credentials, paid services, hosting, DNS, production deployment, or changes to `main` were made.


## Phase 1 implementation detail — 2026-11-30

The isolated `auth-service/` pilot now includes:

- NestJS 11 / TypeScript 5.9, Node.js 24 target and PostgreSQL 16 integration.
- CSPRNG six-digit OTP generation and HMAC-SHA256 OTP digest with timing-safe comparison.
- Keyed HMAC identifiers for phone and IP buckets; raw phone and IP values are not stored in OTP challenge/rate-limit tables.
- PostgreSQL atomic fixed-window quotas for request and verify routes, separately keyed by phone and source IP.
- Per-phone resend serialization with advisory transaction locks and persistent cooldown.
- Failed-attempt counting, challenge expiry and single-use consumption.
- Atomic OTP consumption plus creation of a 10-minute opaque onboarding grant; only the grant hash is stored. The repository exposes one-time grant consumption for the future profile-completion transaction.
- Configuration bounds, fail-closed disabled delivery adapter, ordered SQL migration runner and retention cleanup script.
- Unit tests, PostgreSQL integration test source and dedicated GitHub Actions workflow.

### Verification boundary

The dedicated GitHub Actions run `46491460613` completed successfully against code commit `5b7a786404f44218a7081c828aa80d03cfeeb1e3`: Node 24 dependency installation, TypeScript typecheck, all three PostgreSQL migrations, 16 unit/integration tests (16 passed, 0 failed), and production TypeScript build all passed. A generated `package-lock.json` was uploaded as a short-lived Actions artifact (`auth-service-package-lock`, artifact `15412866416`) but is not yet committed to the repository. No local test run is claimed. The code is CI-verified for this commit, but it remains a development pilot and is not production-ready.

### Next implementation gates

1. Obtain a reproducible dependency lockfile and verify Node 24 CI with PostgreSQL 16.
2. Fix any compiler/test/integration failures found by that run.
3. Implement onboarding completion that atomically consumes the grant and creates a unique verified-phone account with server-side 18+ validation.
4. Implement session table, one-active-session constraint, access token/session checks, refresh rotation and logout revocation.
5. Add Redis-backed distributed controls if PostgreSQL fixed-window quotas prove insufficient under load; keep database quotas as durable fallback where appropriate.
6. Reconcile Android API contract and remove the unverified hard-coded endpoint on a separate Android branch.
7. Perform security review and staging tests only after owner-approved hosting/provider decisions.

No Production deployment, paid service, provider credential, domain, DNS, or change to `main` was performed.
