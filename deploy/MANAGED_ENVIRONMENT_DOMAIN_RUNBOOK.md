# Managed Deployment Environment and Domain Runbook

Status: preparation only. Do not create paid services, domains, DNS records, or production deployments from this document.

## Current account/authentication model — important

The current approved account model is username + password, with server-side 18+ eligibility and optional device-bound biometric sign-in. Phone OTP registration/login has been retired in the current account model; legacy OTP endpoints return HTTP 410. Do not purchase an SMS gateway or add an SMS credential as a deployment prerequisite. Phone-number discovery is a separate product feature and remains disabled. Revisit SMS only if the owner explicitly changes the account model.

## Environment inventory

Set values through the managed PaaS secret/environment panel, separately for staging and production. Never commit actual values or paste them into support tickets, chat, screenshots, or this document.

| Variable | Requirement / handling |
| --- | --- |
| NODE_ENV | `production` for production; `staging` is not currently an accepted enum, so use the supported environment convention only after code validation. Current validator accepts development, test, production. |
| PORT | Platform-provided port; app defaults to 3000. |
| DATABASE_URL | Required in production; inject from the linked managed PostgreSQL service. |
| DATABASE_SSL | Must be `true` for managed remote PostgreSQL. |
| DATABASE_TLS_HOST | Set to the provider's certificate-matching private DB hostname when required; never disable certificate verification. |
| DB_POOL_MAX | Start conservatively (current default 10); tune after measured concurrency and DB connection limits. |
| REDIS_URL | Required when production rate limiting is enabled; inject from managed Redis. |
| RATE_LIMIT_STORAGE | Must be `redis` in production. |
| RATE_LIMIT_KEY_SECRET | Unique random secret, at least 32 characters; generate/store only in the provider secret UI. |
| TRUST_PROXY | Enable only when the app is behind the known trusted ingress proxy chain. |
| TRUST_PROXY_HOPS | Match the exact trusted proxy hop count; current default is 0. Never trust arbitrary client forwarding headers. |
| CORS_ORIGINS | Exact comma-separated browser origins only; do not use wildcard with credentials. Native Android/iOS clients do not require browser CORS. |
| MIN_SUPPORTED_APP_VERSION | Semver; maintain a deliberate minimum-version policy. |
| LATEST_APP_VERSION | Semver; must not be lower than the minimum supported version. |
| ANDROID_STORE_URL | Store URL when available; otherwise keep empty. |
| IOS_STORE_URL | Store URL when available; otherwise keep empty. |

Before launch, compare this list with the current `validateEnvironment` implementation and `.env.example`. Any newly introduced variable must have validation, safe defaults for local development, documentation, and tests before production use.

## Managed service linking order

1. Create the managed PostgreSQL service in the provider dashboard; enable PostGIS and TLS. Link it to the API app so `DATABASE_URL` is injected by the platform.
2. Confirm the certificate-matching private hostname in the provider console. Configure `DATABASE_TLS_HOST` only if the provider's injected URL hostname does not match its TLS certificate.
3. Create managed Redis, set a dedicated password/ACL if offered, and link it to the API app. Verify `REDIS_URL` is injected securely.
4. Add the application-only secret `RATE_LIMIT_KEY_SECRET` using the provider's secret generator or a trusted password manager; do not reuse database/Redis credentials.
5. Set `NODE_ENV=production`, `DATABASE_SSL=true`, `RATE_LIMIT_STORAGE=redis`, exact proxy settings, and app-version variables.
6. Add S3 variables only after the private media adapter is implemented, tested, and a provider is explicitly selected. Do not add placeholder credentials or enable media routes prematurely.
7. Keep payment, SMS/OTP, and other external integrations absent unless the current product model requires them and the owner separately approves them.

## Domain and TLS runbook

1. Owner selects and purchases a domain through an approved registrar. Domain purchase and renewal are owner-controlled costs.
2. In the PaaS dashboard, add the chosen hostname to the API app's custom-domain section and copy the exact DNS record(s) shown by the platform. Do not guess A, AAAA, CNAME, or TXT values.
3. At the registrar's DNS panel, create only the records requested by the PaaS console. Remove conflicting records only after confirming they are obsolete and recording the current DNS state.
4. Wait for DNS propagation and use the provider's domain verification status. Do not claim the hostname is live before the platform verifies it.
5. Enable provider-managed TLS/ACME from the dashboard if supported. Confirm certificate issuance, renewal status, and HTTPS redirect behavior.
6. Keep database TLS separate from public API TLS. The backend database client enforces certificate verification (`rejectUnauthorized: true`); never work around certificate mismatch by disabling verification.
7. Configure `CORS_ORIGINS` only if a browser-based web client exists, using exact `https://` origins. Do not add the API hostname automatically unless it is a real browser origin.
8. Test HTTPS liveness, readiness, API authentication, and version endpoints from an external browser. Avoid exposing Swagger/API docs in production; current code intentionally disables Swagger when `NODE_ENV=production`.

## Release safety

- GitHub branch and CI must be green before connecting the branch to a staging app.
- Set the PaaS root directory to `backend` only if the provider uses the documented monorepo mode; keep the repository root as Docker build context where required by the custom Dockerfile.
- Configure the release migration phase exactly as specified in `backend/sakoocloud.yaml`. Review migration logs before declaring the release healthy.
- Start with staging and synthetic data. Confirm database TLS, PostGIS, Redis rate limiting, backup, restore, health checks, logs, and rollback before any production plan.
- Never enable automatic production deployment from an unreviewed branch. No merge or production deploy is authorized by this runbook.

## Preflight checklist

- [ ] Owner-approved domain and provider plan.
- [ ] Separate staging and production service/environment boundaries.
- [ ] PostgreSQL/PostGIS provisioned and linked; TLS hostname verified.
- [ ] Redis provisioned and linked; production rate limiter tested fail-closed.
- [ ] All secrets entered in provider secret UI and absent from Git.
- [ ] Proxy hop count and direct-backend network exposure reviewed.
- [ ] Exact CORS origins configured only if needed.
- [ ] Backup schedule and isolated restore drill completed.
- [ ] Health checks and alert routing tested.
- [ ] Domain DNS verified and HTTPS certificate active.
- [ ] CI success, migration review, smoke tests, and rollback rehearsal complete.

## Current boundary

No domain, DNS, provider service, database, Redis, bucket, secret, or deployment has been purchased or provisioned. This is a browser-only operator plan. If the selected provider requires terminal/SSH for any mandatory routine step, that provider/workflow does not satisfy the project's no-terminal requirement without an equivalent supported dashboard action.