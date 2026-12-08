# Messaging outbox worker — implementation and safety boundaries

## What is implemented
- A standalone Node worker uses the existing PostgreSQL and Redis dependencies; no new package dependency or WebSocket package is introduced.
- Migration 035 adds `available_at` for retry scheduling and `dead_lettered_at` for bounded failure handling. Existing outbox rows become immediately eligible.
- Workers claim batches in short transactions with `FOR UPDATE SKIP LOCKED`, unique lock tokens and expiring leases.
- Only identifier metadata is published to Redis channel `dorehami:messaging:outbox`. Message bodies and sender data are never published.
- A row is marked published only after Redis reports at least one active subscriber. A zero-subscriber publish is treated as a delivery failure and retried with backoff instead of silently discarding the event.
- Delivery is at-least-once: a crash after publish but before the database acknowledgement can cause a duplicate. Consumers must deduplicate by eventId/messageId. A positive subscriber count confirms Redis fan-out acceptance, not that every consumer completed processing.
- Transient failures use bounded exponential backoff; after the configured attempt limit the row is retained with `dead_lettered_at` for inspection. No row is deleted.
- Error logs omit payloads, user content, credentials and connection strings.

## Runtime controls
- Worker is disabled unless `MESSAGING_OUTBOX_WORKER_ENABLED=true` is explicitly supplied.
- Required only when enabled: `DATABASE_URL` and `REDIS_URL`.
- Optional bounds: `MESSAGING_OUTBOX_BATCH_SIZE` (1–100, default 25), `MESSAGING_OUTBOX_LEASE_SECONDS` (10–300, default 30), `MESSAGING_OUTBOX_MAX_ATTEMPTS` (1–50, default 12), `MESSAGING_OUTBOX_POLL_MS` (100–30000, default 1000), and `MESSAGING_OUTBOX_REDIS_CHANNEL`.
- The worker is a separate process; it is not imported into the HTTP API startup path.
- Do not enable it against a live database or production Redis as part of this PR. No gateway subscribes to this channel yet.

## Remaining verification and rollout gates
- Run migration twice and verify idempotency/schema.
- Policy tests cover bounded settings, exponential retry, identifier-only payloads, invalid events/payloads, and zero-subscriber acknowledgement rejection.
- Database integration tests now exercise trigger-created outbox rows, two concurrent claimers using `FOR UPDATE SKIP LOCKED`, non-overlapping claims, expired lease recovery, retry backoff eligibility and retained dead-letter state at the bounded attempt threshold.
- Delivery-boundary unit tests now simulate Redis outage, zero subscribers, a successful publish followed by failed database acknowledgement (same eventId is redelivered, proving at-least-once semantics), and failure to persist retry state (lease recovery remains possible).
- Graceful-shutdown unit coverage now verifies that an in-flight publish is allowed to finish and all unprocessed rows in the claimed batch have their leases released immediately for another worker.
- Still required: a real Redis/PostgreSQL fault-injection test of crash-after-publish and a process-level SIGTERM test against live local services.
- Add a consumer/gateway only after access-token/session validation, active membership checks before every fan-out, revocation handling, origin restrictions, connection quotas and reconnect catch-up are implemented and tested.
- Keep `Config.USE_FAKE_CHAT=true`; no live chat, production migration, worker activation or deployment is authorized by this change.
