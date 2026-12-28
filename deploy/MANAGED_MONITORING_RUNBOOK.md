# Managed Monitoring and Incident Runbook

Status: operational specification for a future managed environment; no monitoring account, alert destination, or deployment is configured.

## Existing application health contract

- Liveness: GET /v1/health/live. Returns HTTP success while the NestJS process can serve requests. Configure the PaaS liveness probe against this path.
- Readiness: GET /v1/health/ready. Returns success only when the configured PostgreSQL connection passes its readiness query. Configure the PaaS readiness probe against this path.
- The current readiness endpoint checks PostgreSQL only. It does not report Redis, S3, SMS, or third-party provider health. Monitor those managed services separately; do not describe the current endpoint as a full dependency-health report.
- The application uses request IDs. Use them to correlate application and provider logs, but never log OTP values, access tokens, passwords, database URLs, object-storage credentials, presigned URLs, or message/media contents.

## Minimum launch monitoring

- External uptime: check the public API liveness endpoint at a regular interval from outside the provider network.
- Readiness: alert when the readiness endpoint fails continuously, but avoid treating a single transient probe as a confirmed outage.
- Application: monitor 5xx rate, request latency (p50/p95/p99), request volume, process restarts, memory/CPU, and container health.
- PostgreSQL: monitor connection saturation, CPU/memory, storage, slow queries, lock waits, backup failures, and replication/PITR health where available.
- Redis: monitor availability, connection errors, memory/evictions, command latency, and restart events. Because production rate limiting depends on Redis, Redis loss is an availability/security event requiring an alert.
- Object storage (once implemented): monitor upload/download failures, presign errors, request/egress/capacity growth, cleanup lag, and validation rejection spikes.
- OTP provider (once selected): monitor delivery success/failure, latency, throttling, and spend/quotas without recording OTP codes or full phone numbers in logs.

## Alert design

- Page/urgent: sustained API outage, readiness failure, elevated 5xx rate, repeated container crash loops, database unavailable/saturated, Redis unavailable in production, or suspected credential exposure.
- High priority: backup failure, storage nearing quota, unusual media upload volume, OTP delivery degradation, or sustained latency regression.
- Informational: deployment started/completed, rollback completed, scheduled cleanup summary, and restore drill results.
- Set thresholds from measured staging baselines and agreed service objectives. Do not invent production SLOs or alert thresholds before traffic and provider behavior are measured.
- Every alert must identify the affected service, environment, time window, runbook, and request/correlation ID when available. Do not include secrets or user content.

## Browser-only operational workflow

1. Open the provider dashboard and select the correct environment before inspecting logs, metrics, or service health.
2. Check application liveness/readiness, recent deployment events, restarts, resource utilization, and error logs.
3. Check PostgreSQL and Redis service health independently. For media storage and OTP, inspect provider status/metrics only after those integrations exist.
4. Correlate errors using request IDs and timestamps. Redact personal data before sharing evidence.
5. If a recent deployment correlates with the incident, use the provider's supported rollback control only after confirming the target version and impact. Record the action.
6. If the database is unhealthy, do not restart or restore it reflexively. Follow the backup/restore runbook and preserve the last known-good state.
7. After recovery, verify liveness and readiness, then perform non-destructive smoke tests. Confirm that no real OTP, payment, referral payout, or user notification was triggered.

## Deployment gates

- Liveness and readiness paths are configured separately in the PaaS console.
- Logs and metrics are visible to authorized operators and retained for an approved period.
- Alert routing has been tested with a harmless test event.
- PostgreSQL backup-failure and Redis-unavailable alerts are active.
- Rollback procedure has been rehearsed in staging.
- Logs are reviewed for accidental secrets, signed URLs, OTPs, tokens, phone numbers, and private message/media content.

## Current limitations

- No production/staging deployment, external uptime monitor, alert channel, or monitoring subscription has been created.
- Current readiness checks PostgreSQL only. Redis and future S3/OTP dependencies require independent monitoring or a separately reviewed health-check enhancement.
- Monitoring retention, alert delivery method, on-call ownership, RPO/RTO, and service objectives remain environment decisions to finalize after provider selection and staging measurements.

## No-terminal boundary

All operator actions described here use provider dashboards and supported monitoring interfaces. If a provider requires SSH/CLI for routine log access, health inspection, rollback, or alert setup, it does not meet the project's browser-only operational requirement unless the provider supplies an equivalent supported UI.