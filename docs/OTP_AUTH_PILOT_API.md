# Dorehami OTP Pilot — Implemented API Surface

**Status:** Development pilot contract. It describes the isolated NestJS branch only; it is not the final public API contract and is not connected to the Android application.

Base path: `/`

All requests use JSON over HTTPS in any remotely hosted environment. No production endpoint is configured.

## 1. Request OTP

`POST /auth/otp/request`

Request:

```json
{
  "phone": "09121234567"
}
```

Successful provider delivery response:

```json
{
  "message": "If the number is eligible, a verification code will be sent."
}
```

Status: `202 Accepted`.

Possible errors:
- `400 Bad Request`: invalid Iranian mobile number or unavailable source IP.
- `429 Too Many Requests`: persistent per-phone/per-IP quota or resend cooldown.
- `503 Service Unavailable`: delivery adapter unavailable.

The response message does not disclose whether an account exists. In this pilot the delivery adapter is intentionally disabled, so the endpoint will fail closed with 503 after invalidating the pending challenge. No OTP is returned in the API response.

## 2. Verify OTP

`POST /auth/otp/verify`

Request:

```json
{
  "phone": "09121234567",
  "code": "012345"
}
```

Successful response:

```json
{
  "verified": true,
  "onboardingToken": "opaque-one-time-token"
}
```

Unsuccessful response:

```json
{
  "verified": false
}
```

Status: `200 OK` for valid/invalid codes. Invalid phone values return 400; request quotas return 429.

The onboarding token is generated with 256 bits of cryptographic randomness, expires after 10 minutes, is stored only as a SHA-256 digest and can be consumed once through the repository. It is not an access token and must not authorize normal application APIs.

## 3. Security and persistence

- Phone input is normalized to Iranian E.164; Persian and Arabic numerals are accepted.
- OTP is six digits from Node.js cryptographic RNG.
- OTP challenge digest is HMAC-SHA256 keyed by `OTP_HASH_SECRET`; comparison is timing-safe.
- Raw phone numbers and source IP addresses are not persisted in the OTP challenge/rate-limit tables. Keyed HMAC identifiers are stored instead.
- Request and verify quotas are persistent PostgreSQL fixed-window buckets, independently scoped by phone and source IP.
- Resend creation is serialized per phone using a PostgreSQL advisory transaction lock.
- Wrong attempts are counted atomically; successful verification atomically consumes the challenge and creates the onboarding grant.
- No account lookup occurs in this pilot API.
- No real SMS/Bale/email provider is configured.
- Express proxy trust is not enabled. Before staging behind a load balancer, configure only explicitly trusted proxy CIDRs; do not trust arbitrary forwarded headers.

## 4. Explicit non-goals / not implemented

- Account creation/profile completion and verified-phone uniqueness.
- Server-side 18+ enforcement.
- Access/refresh token issuance, one-active-session enforcement and logout.
- Android integration and generated OpenAPI contract tests.
- Redis-backed distributed rate limiting, trusted-proxy deployment setup and production observability.
- Production delivery provider, secrets, hosting, DNS or deployment.
