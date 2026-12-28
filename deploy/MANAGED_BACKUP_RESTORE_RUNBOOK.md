# Managed Backup and Restore Runbook

Status: operational procedure for a future managed staging/production environment. No database or storage service is provisioned by this document.

## Objectives

- PostgreSQL is the authoritative store for accounts, relationships, messages, subscriptions, referrals, audit records, and media metadata.
- Redis is disposable infrastructure for cache, throttling, and short-lived coordination. Do not store the only copy of business data in Redis.
- Object storage holds media bytes; Postgres holds ownership, authorization, lifecycle, and object-key metadata.
- Restore must be possible from the provider's browser console without SSH or terminal access.

## Before enabling scheduled backups

1. In the provider console, confirm the database is the intended managed PostgreSQL instance and that PostGIS is enabled.
2. Enable automated backups and select the retention period approved for the environment. The initial operational target is at least 7 daily restore points for staging and 14-30 days for production, subject to provider plan, privacy obligations, and cost approval.
3. If point-in-time recovery is available on the selected database tier, confirm its recovery window and prerequisites. Do not assume PITR is enabled merely because backups are enabled.
4. Confirm backups are stored separately from the primary database failure domain, and review provider encryption and access-control settings.
5. Record the backup schedule, retention, recovery window, restore permissions, and provider support route in the restricted operations record. Never copy database credentials or backup download URLs into this repository.
6. Configure a separate isolated restore target. Never restore over production during a drill.

## Routine checks

- Weekly: inspect the provider console for the latest successful backup timestamp, retention coverage, backup failures, and database storage growth.
- Monthly: restore the newest backup into an isolated database using the provider's restore workflow. Record start/end time, selected restore point, result, and any errors.
- Quarterly: perform a point-in-time recovery exercise if the selected plan supports PITR. Choose a timestamp in the approved test window and verify that the recovered database is isolated.
- After schema or migration changes: confirm the restore target can start the current application image and that the migration history is coherent. Never use restore testing as a reason to run unreviewed migrations against production.

## Browser-only restore drill

1. Open the provider dashboard and select the intended PostgreSQL service.
2. Open its backup/restore area and verify the source backup timestamp and target environment before proceeding.
3. Choose restore-to-new-instance or restore-to-new-database when available. Name it clearly as a temporary isolated restore; do not select an option that overwrites the active database.
4. Wait for the provider to report completion. If the console provides connection details, place them only in the temporary staging app's secret settings; do not paste them into chat, tickets, or source control.
5. Verify the restored service reports healthy, PostGIS extension is present, expected schema/migration records exist, and representative row counts are plausible. Use approved dashboard/query UI if available; do not expose personal data in screenshots or logs.
6. Point a temporary non-production app instance at the restored database through its environment-variable panel. Keep external SMS, payment, referral payout, and user-notification integrations disabled.
7. Run the application's health/readiness checks and a small set of non-destructive smoke tests. Confirm authentication data, relationship constraints, and media metadata are internally consistent without sending real messages or payments.
8. Record the result and measured recovery time. Delete the temporary restored instance using the provider dashboard after evidence is captured and approved.

## Redis recovery

- Redis is not a backup source of truth. The selected managed Redis service may not provide managed backups; verify the current provider plan rather than assuming it does.
- After Redis loss, recreate the service from the provider console, rotate credentials if compromise is suspected, update the app's secret setting, and restart/redeploy through the provider UI.
- Rebuild cache and rate-limit state from PostgreSQL/application activity. Any security-sensitive throttling state that must survive Redis loss needs a separately designed durable control; do not silently rely on Redis persistence.
- Never restore an old Redis snapshot over newer PostgreSQL state unless a specific recovery procedure has been designed and reviewed.

## Object-storage recovery and deletion

- Confirm the provider's durability, versioning, lifecycle, and backup semantics before production. S3 versioning is not a substitute for application-level retention and deletion.
- Keep object storage private. Restrict console access and service credentials to named operators and the backend service identity.
- Test recovery of a synthetic object and metadata record in staging. Validate that authorization remains enforced after restore.
- Ensure lifecycle rules abort incomplete multipart uploads and that expired story media is removed or inaccessible according to the product retention policy.

## Incident response

1. Declare the incident and freeze risky writes or deployment changes through the provider console when appropriate.
2. Identify the last known-good backup and estimate the recovery point. Do not promise zero data loss unless the provider's actual recovery capability supports it.
3. Restore into an isolated target first. Validate integrity and application compatibility before any production cutover.
4. Obtain owner approval before switching production traffic or overwriting any active resource.
5. After recovery, rotate affected secrets, review access logs, verify TLS and network restrictions, and document data loss/replay actions.

## Required evidence before launch

- Screenshot/export-free written record of backup schedule, retention, and latest successful backup.
- Successful monthly isolated restore drill with measured recovery time.
- Documented RPO and RTO approved by the owner; do not invent targets before measuring the selected plan.
- Verified PostgreSQL/PostGIS restore and application smoke test.
- Confirmed Redis is treated as rebuildable state.
- Confirmed no credentials or private user data are present in operational documentation.

## No-terminal boundary

All user-operated steps in this runbook are provider dashboard actions and application health checks. If a provider requires SSH/CLI for backup restore, choose a different managed workflow or have the provider perform the operation through its supported console/support process; do not make terminal access a hidden prerequisite for the owner.