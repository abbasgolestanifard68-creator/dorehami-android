# OTP Authentication Pilot — Acceptance Matrix

This matrix is the test oracle for the first OTP pilot. Each requirement must map to implementation, automated test, and evidence before the pilot can be marked complete.

| ID | Requirement | Minimum test evidence | Severity |
|---|---|---|---|
| OTP-01 | E.164 phone validation | Accept valid Iranian mobile; reject malformed and unsupported numbers | High |
| OTP-02 | Secure OTP generation | CSPRNG; exactly six digits; no deterministic/random weak generator | Critical |
| OTP-03 | OTP secret storage | Persist keyed hash only; assert plaintext code absent from DB/log/output | Critical |
| OTP-04 | Expiration | Reject expired challenge | High |
| OTP-05 | Single use | Reject second successful use of same challenge | Critical |
| OTP-06 | Attempt limit | Lock/invalidate after configured failed attempts | Critical |
| OTP-07 | Resend cooldown | Reject resend before cooldown expires | High |
| OTP-08 | Persistent rate limit | Enforce per-phone and per-source limits across app restarts/instances | Critical |
| OTP-09 | Delivery failure | Invalidate pending challenge and fail closed if provider send fails | Critical |
| OTP-10 | No account enumeration | Request response does not disclose whether phone exists | High |
| OTP-11 | Unique verified phone | Concurrent registration cannot create two accounts for same verified phone | Critical |
| OTP-12 | Onboarding scope | Onboarding token cannot access normal authenticated endpoints | Critical |
| OTP-13 | Age restriction | Server rejects users under 18 using server-calculated age | Critical |
| OTP-14 | Single active session | Concurrent login attempts result in at most one active session | Critical |
| OTP-15 | Session revocation | Logout immediately invalidates session-bound access and refresh tokens | Critical |
| OTP-16 | Refresh rotation | Old refresh token cannot be reused; reuse revokes token family | Critical |
| OTP-17 | Device metadata | Installation ID is treated as untrusted metadata, not proof of device identity | Medium |
| OTP-18 | Gender option | `unspecified` remains valid per product requirement | High |
| OTP-19 | IP policy | IP changes do not silently lock out legitimate mobile users; risk/recovery behavior tested | High |
| OTP-20 | Client/server contract | Android request and response schemas match OpenAPI and contract tests | Critical |
| OTP-21 | TLS/config | No cleartext production endpoint; API base is environment-configured | Critical |
| OTP-22 | Secret hygiene | No OTP, JWT secret, provider credential, token, or private key in source/logs | Critical |
| OTP-23 | App version policy | Mandatory update decision is enforced by server policy | High |
| OTP-24 | Observability | Request IDs and safe security events logged; no phone/OTP/token leakage | High |

## Release gate

- All Critical requirements: PASS.
- All High requirements: PASS or explicitly risk-accepted by owner.
- Integration tests run against PostgreSQL.
- CI build, typecheck, lint and tests pass.
- Security review has no unresolved Critical/High findings.
- Android contract tests pass.
- No production credentials/provider required for this pilot.
- Production acceptance remains NOT PERFORMED until a separately approved staging/production deployment and device test.


## Current implementation evidence — 2026-11-30

Status below describes code present on the pilot branch only. It is not a release approval. Green Node 24 / PostgreSQL 16 CI is verified at code commit `5b7a786404f44218a7081c828aa80d03cfeeb1e3` (run `46491460613`): typecheck, migrations, 16 tests and build passed.

| ID | Pilot implementation status | Remaining evidence / gap |
|---|---|---|
| OTP-01 | Implemented for Iranian mobile E.164 normalization; Persian/Arabic digits accepted | Unit tests must pass in CI; broader international support is not in this pilot |
| OTP-02 | Uses Node crypto CSPRNG for six-digit OTP | CI execution and security review pending |
| OTP-03 | OTP digest uses HMAC-SHA256; raw phone is replaced by keyed HMAC identifier in challenge table | Verify DB/log absence with integration evidence; secrets rotation plan pending |
| OTP-04 | Expiry checked in repository queries | Expiry integration test and CI passed at run `46491460613` |
| OTP-05 | Atomic conditional consume; successful verify issues one-time onboarding grant in same transaction | CI concurrency test pending |
| OTP-06 | Failed attempts increment atomically and invalidate at configured threshold | CI test evidence pending |
| OTP-07 | PostgreSQL advisory lock serializes per-phone resend; cooldown is persistent | CI concurrency test pending |
| OTP-08 | Persistent PostgreSQL fixed-window quotas for request and verify by phone and IP; keys are HMACed | CI evidence pending; trusted proxy CIDRs must be configured before staging |
| OTP-09 | Disabled provider fails closed; challenge invalidated on delivery failure | Real provider adapter remains intentionally absent |
| OTP-10 | Request response is generic and does not query whether an account exists | Full account lifecycle enumeration tests remain pending |
| OTP-12 | Successful OTP verification creates a 10-minute opaque onboarding token; only token hash is stored; repository supports one-time consume | Profile completion must consume grant atomically with account creation; no account endpoint yet |
| OTP-22 | No provider credentials or production secrets committed; runtime config rejects weak hash secret | Secret scanning and full log review pending |

All other acceptance items remain open unless supported by a separate implementation and test. In particular, account uniqueness, age 18+, session lifecycle, refresh rotation, logout revocation, Android contract integration, app version policy, TLS deployment and production security sign-off are not implemented by this slice.
