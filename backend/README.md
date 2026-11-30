# Dorehami Backend — NestJS foundation

This folder is the approved-direction NestJS modular-monolith foundation. It is intentionally separate from the historical Fastify prototype on `claude/backend-foundation`.

## Requirements
- Node.js 20+
- npm

## Local development
```bash
cd backend
npm install
npm run dev
```

The API listens on port 3000 by default. Liveness: `GET /v1/health/live`.

## Current implementation status
- NestJS application bootstrap and modular module boundaries: implemented.
- Helmet security headers, restrictive CORS allowlist, DTO validation: implemented.
- Liveness endpoint: implemented.
- Readiness endpoint: deliberately returns 503 until a database health check is wired.
- OTP request/verify route shapes: present but deliberately return 503. No OTP provider, challenge store, database, or production authentication is connected.
- No production credentials, SMS/Bale integration, token issuance, or account creation are implemented.

## Configuration
- `PORT`: optional, defaults to 3000.
- `CORS_ORIGINS`: comma-separated exact origins. Empty means no browser origins are allowed.

## Tests
```bash
npm test
npm run typecheck
npm run build
```

A committed npm lockfile is still required before treating dependency installation as reproducible. CI currently installs the exact top-level versions declared in package.json, but transitive dependencies are not fully locked.
