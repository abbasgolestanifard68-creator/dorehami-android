# Dorehami OTP Auth Service — Pilot

Implemented endpoint behavior: see [`docs/OTP_AUTH_PILOT_API.md`](../docs/OTP_AUTH_PILOT_API.md).

NestJS + TypeScript OTP pilot. This is a controlled development slice, not a production-ready authentication service.

## Local setup

- Node.js 24+
- PostgreSQL 16+
- Run `npm run db:migrate` to apply all ordered SQL migrations and record them in `schema_migrations`.
- Copy `.env.example` to `.env`; generate a random `OTP_HASH_SECRET` of at least 32 characters.
- Run `npm install`, `npm run db:migrate`, `npm run typecheck`, `npm test`, and `npm run build`.

## Safety defaults

- No SMS, Bale, email, or other real delivery provider is configured.
- The delivery adapter is deliberately disabled and fails closed.
- OTP plaintext is never returned by the API or stored in PostgreSQL.
- Phone numbers and client IP addresses are not stored in raw form in the OTP tables; keyed HMAC identifiers are used for challenge lookup and rate-limit buckets.
- PostgreSQL enforces per-phone and per-IP fixed-window quotas atomically. Defaults: 5 OTP requests per phone and 20 per IP, plus 10 verification attempts per phone and 60 per IP, per 15 minutes.
- Express proxy trust is not enabled by default. Before staging behind a load balancer, configure only the exact trusted proxy CIDRs; never trust arbitrary forwarded-for headers.
- OTP values are generated with Node's cryptographic RNG and stored as HMAC-SHA256 digests.
- Successful verification atomically consumes the OTP challenge and issues a random, 10-minute onboarding bearer token; only its SHA-256 digest is stored, and the grant can be consumed once by the future onboarding transaction.
- The API response does not return whether a phone account exists.
- Do not expose this service publicly or use real user phone numbers during the pilot.

## Current limitations — not production-ready

- This pilot implements the OTP challenge slice only; successful verification does not yet issue onboarding/access/refresh tokens.
- Per-phone resend cooldown is implemented in the PostgreSQL repository; distributed source-IP rate limits, Redis integration, account enumeration testing, verified-phone identity linking, age validation, session issuance/revocation, refresh rotation, audit events, and OpenAPI contract tests remain future gates.
- The repository adapter has an initial PostgreSQL integration test; concurrency/load tests and trusted-proxy deployment configuration remain staging gates.
- Run the SQL cleanup script on a controlled schedule to remove expired OTP challenges and stale rate-limit buckets.
- No production configuration, provider credentials, domain, hosting, or deployment is included.
