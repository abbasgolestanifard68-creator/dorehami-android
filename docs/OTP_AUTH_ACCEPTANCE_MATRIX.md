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
