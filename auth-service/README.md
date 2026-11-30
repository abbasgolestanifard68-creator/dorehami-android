# Dorehami OTP Auth Service — Pilot

NestJS + TypeScript OTP pilot. This is a controlled development slice, not a production-ready authentication service.

## Local setup

- Node.js 24+
- PostgreSQL 16+
- Apply `database/migrations/001_create_otp_challenges.sql`.
- Copy `.env.example` to `.env`; generate a random `OTP_HASH_SECRET` of at least 32 characters.
- Run `npm install`, `npm run typecheck`, `npm test`, and `npm run build`.

## Safety defaults

- No SMS, Bale, email, or other real delivery provider is configured.
- The delivery adapter is deliberately disabled and fails closed.
- OTP plaintext is never returned by the API or stored in PostgreSQL.
- OTP values are generated with Node's cryptographic RNG and stored as HMAC-SHA256 digests.
- The API response does not return whether a phone account exists.
- Do not expose this service publicly or use real user phone numbers during the pilot.

## Current limitations — not production-ready

- This pilot implements the OTP challenge slice only; successful verification does not yet issue onboarding/access/refresh tokens.
- Per-phone resend cooldown is implemented in the PostgreSQL repository; distributed source-IP rate limits, Redis integration, account enumeration testing, verified-phone identity linking, age validation, session issuance/revocation, refresh rotation, audit events, and OpenAPI contract tests remain future gates.
- The repository adapter must receive concurrency and PostgreSQL integration tests before staging.
- No production configuration, provider credentials, domain, hosting, or deployment is included.
