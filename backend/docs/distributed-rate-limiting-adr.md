# ADR: Distributed API Rate Limiting

- Status: Identity-aware IP + operation-subject throttling implemented on feature branch; production rollout blocked pending further review and operational hardening
- Date: 2026-12-03
- Scope: NestJS API foundation
- Branch: `codex/password-lockout-session-foundation-2026-11-30`

## Context

The in-process default `@nestjs/throttler` storage cannot share counters between API replicas and loses state on restart. A global 100 requests / 60 seconds limit is only a coarse baseline, not a complete abuse-control policy.

## Decision

Use Redis as the shared backing store for throttling when configured. Keep NestJS guards as the policy enforcement layer; do not create a second competing limiter in controllers.

The Redis adapter uses a Lua script for atomic fixed-window increment and expiry. It is implemented against the installed `@nestjs/throttler` 6.8.0 storage contract and the Redis 5 client. Production configuration requires Redis; development/test may use in-memory storage when explicitly allowed by environment validation.

## Implemented behavior (verified in CI)

- Global default: 100 requests / 60 seconds.
- Route overrides enforce independent IP, keyed identity-subject, and (where supplied) keyed installation-subject buckets for OTP request/verify, password setup/login, device credential challenge/register/revoke, device-login challenge/verify, and session refresh. Phone, challenge ID, refresh token, and onboarding grant feed the identity bucket; installation ID feeds a separate bucket. Initial budgets: OTP request 3/15m; OTP verify 5/10m; password setup 3/15m; password login 5/15m; device challenge 10/10m; credential register/revoke 3/15m; device-login challenge 10/10m; device-login verify 5/10m; refresh 30/10m.
- Identity subjects (phone, challenge ID, refresh token, onboarding grant) and installation IDs are independently converted to HMAC-SHA256 trackers using `RATE_LIMIT_KEY_SECRET`; Redis storage also HMACs every final key, including IP-based keys. Raw IPs, phone numbers, tokens, challenge IDs, and installation IDs are not stored in Redis key names. Production requires a secret of at least 32 characters. The CI secret is test-only.
- Redis keys are SHA-256 pseudonymized and namespaced; raw IP/account/device identifiers are not written into key names.
- Redis increments and TTL assignment are atomic through Lua.
- Redis storage errors fail closed with controlled HTTP 503 `RATE_LIMITER_UNAVAILABLE`; no local-memory fallback occurs after Redis has been selected.
- CI runs Redis 7, applies migrations twice, typechecks, runs unit/HTTP integration tests, and builds the production backend.
- CI run for the adapter and type-contract fix: https://github.com/abbasgolestanifard68-creator/dorehami-android/actions/runs/46934138188
- The current PR head also has successful backend and Android checks; see PR #30.

These checks establish adapter compatibility and build/test success. They do not establish production readiness or real-world traffic capacity.

## Known gaps — do not treat as production-ready

1. Identity tracker uses phone, challenge ID, refresh token, or onboarding grant as the identity dimension; installation ID is enforced in a separate independent bucket. It does not yet resolve authenticated user IDs from the session guard, because the global throttler guard executes before route-level access-token guards. Authenticated account-level quotas need a dedicated guard-order design.
2. The current design enforces IP + one identity-subject bucket + a separate installation bucket where an installation ID is supplied. It does not yet enforce a stable database user ID dimension across authenticated endpoints.
3. Redis readiness/health telemetry, TLS/ACL secret provisioning, network isolation, connection bounds, secret rotation, and operational alerting remain deployment tasks.
4. The current Redis outage behavior is global fail-closed when Redis storage is selected, including ordinary routes. A narrower route-specific availability policy requires explicit design and tests.
5. Trusted proxy configuration must match the actual ingress topology, and direct access that bypasses ingress must be blocked at deployment/network level.

## Target policy matrix (starting values for future implementation and tuning)

| Surface | Required dimensions | Initial target |
| --- | --- | --- |
| General API | IP | 100 requests / 60 seconds |
| Password login | IP + normalized account identifier | 5 attempts / 15 minutes |
| OTP request | IP + normalized phone identifier | 3 requests / 15 minutes |
| OTP verify | IP + challenge identifier | 5 attempts / 10 minutes |
| Biometric challenge | IP + installation identifier | 10 requests / 10 minutes |
| Refresh | session identifier + IP | 30 requests / 10 minutes |

The OTP policies remain dormant until a real phone-verification provider is separately approved and integrated. The current OTP endpoints are stubs and must not issue challenges, codes, accounts, or sessions.

## Security and outage requirements

- Each request must satisfy every applicable IP and identity/operation quota.
- Never put phone numbers, access tokens, refresh tokens, or raw device identifiers in Redis keys; use keyed or cryptographic pseudonymization with a documented rotation strategy.
- Return standard HTTP 429 responses with bounded `Retry-After`; do not disclose internal counters or account existence.
- Authentication, OTP, refresh, and other abuse-sensitive routes must fail closed with a controlled 503 when the shared limiter is unavailable.
- Use TLS, ACL-scoped credentials, network isolation, bounded connection/pool settings, and a dedicated key prefix. Never commit secrets.
- Keep persistent password lockout semantics unchanged; rate limiting is an additional control.

## Required follow-up tests

1. Concurrent requests across independently instantiated storage/application instances share one quota.
2. Increment and expiry remain atomic under concurrent load; expired windows reset correctly.
3. Block-duration behavior, TTL bounds, and key cleanup are verified.
4. IP parsing ignores spoofed forwarding headers unless the configured trusted proxy boundary is present.
5. Account and installation dimensions cannot be bypassed by changing unrelated headers.
6. 429 and 503 responses use the standard error envelope and do not reveal whether a phone/account exists.
7. Redis outage fails closed and recovers without stale local counters.
8. Redis restart/reconnect behavior and multi-replica quota consistency are verified.
9. Existing password lockout, session issuance, refresh rotation, challenge single-use, and biometric verification tests remain green.

## Rollout

1. Complete identity-aware multi-dimensional tracker/policy implementation and tests.
2. Add readiness telemetry and production Redis operational controls.
3. Validate trusted ingress and block direct backend bypass.
4. Run isolated staging load/abuse tests and observe 429/503 rates.
5. Consider Production only after trusted phone verification, physical Android tests, independent security review, and explicit deployment approval.

No Redis server, credentials, production configuration, or deployment is created by this ADR.