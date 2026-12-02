# ADR: Distributed API Rate Limiting

- Status: Accepted design; implementation pending
- Date: 2026-12-02
- Scope: NestJS API foundation
- Branch: `codex/password-lockout-session-foundation-2026-11-30`

## Context

The current global `@nestjs/throttler` configuration uses its default in-process storage. Counters are isolated per Node.js process, disappear on restart, and do not enforce a shared quota when multiple API replicas serve traffic. The current global policy (100 requests per 60 seconds) is only a coarse baseline; it is not an endpoint-specific abuse-control policy.

## Decision

Use Redis as the shared backing store for throttling when the Redis service and its operational configuration are available. Keep NestJS guards as the policy enforcement layer; do not implement a second, competing limiter in controllers.

The Redis adapter must provide atomic increment-and-expiry semantics. A Lua script or an equivalent atomic Redis primitive must ensure that concurrent requests cannot create inconsistent counters or extend a fixed window indefinitely. The implementation must be compatible with the installed NestJS Throttler version and must be pinned in the dependency lockfile.

## Key design

- Namespace keys by application, environment, policy, and time window.
- Use a normalized client IP only when proxy trust is explicitly configured for the known ingress. Never trust arbitrary forwarded headers.
- For authenticated requests, add a stable opaque account/session identifier as a separate dimension; do not place phone numbers, access tokens, refresh tokens, or other credentials in Redis keys.
- Hash or otherwise pseudonymize identifiers where practical.
- Apply independent limits to IP, account/session, and sensitive operation dimensions. A request must satisfy every applicable policy.
- Return the standard HTTP 429 response with a bounded `Retry-After`; do not disclose internal counters or account existence.
- Keep successful login and password verification semantics unchanged. Rate limiting is an additional control, not a replacement for persistent password lockout.

## Initial policy matrix (values are starting defaults for tests, not final production tuning)

| Surface | Dimensions | Initial policy |
| --- | --- | --- |
| General API | IP | 100 requests / 60 seconds |
| Password login | IP + normalized account identifier | 5 attempts / 15 minutes |
| OTP request | IP + normalized phone identifier | 3 requests / 15 minutes |
| OTP verify | IP + challenge identifier | 5 attempts / 10 minutes |
| Biometric challenge | IP + installation identifier | 10 requests / 10 minutes |
| Refresh | session identifier + IP | 30 requests / 10 minutes |

The OTP policies are dormant until a real phone-verification provider is integrated. They must not cause OTP stubs to issue challenges, codes, accounts, or sessions.

## Redis outage behavior

- Authentication, OTP, refresh, and other abuse-sensitive routes must fail closed with a controlled 503 when the shared limiter is unavailable; they must not silently fall back to per-process counters.
- Non-sensitive read-only routes may use an explicitly documented fallback only if a later threat review approves it. No implicit fallback is allowed.
- Expose limiter dependency health through readiness/operational telemetry without returning Redis credentials or topology.
- Use TLS, ACL-scoped credentials, network isolation, bounded connection/pool settings, and a dedicated key prefix. Never commit secrets.

## Required tests before enabling

1. Concurrent requests across two independently instantiated application processes share one quota.
2. Increment and expiry remain atomic under concurrent load.
3. Expired windows reset correctly; TTL is bounded and keys are cleaned up.
4. IP parsing ignores spoofed forwarding headers unless the configured trusted proxy boundary is present.
5. Account and installation dimensions cannot bypass limits by changing unrelated headers.
6. 429 and 503 responses use the standard error envelope and do not reveal whether a phone/account exists.
7. Redis outage fails closed on sensitive routes and recovers without stale local counters.
8. Existing persistent password lockout, session issuance, refresh rotation, challenge single-use, and biometric verification tests remain green.

## Rollout

1. Add and pin a Redis client and a Throttler storage adapter compatible with the exact installed NestJS Throttler API.
2. Add validated Redis connection configuration; production must require Redis when distributed throttling is enabled.
3. Add unit, integration, concurrency, and outage tests using an ephemeral Redis service in CI.
4. Enable shared storage in isolated staging and observe 429 rates before production consideration.
5. Keep the in-process default only for local development/test until the shared adapter is explicitly configured.

No Redis server, credentials, production configuration, or deployment is created by this ADR.