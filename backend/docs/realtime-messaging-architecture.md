# Dorehami realtime messaging architecture

## Current state
The current API is authenticated request/response messaging. No WebSocket gateway, push delivery, presence service, or realtime worker is enabled. Keep HTTP as the client transport until a separately reviewed rollout.

## Proposed transport
- NestJS WebSocket Gateway with Socket.IO over TLS/WSS, behind a transport interface.
- Authenticate handshake with the existing opaque short-lived access token by reusing `SessionService.authenticate()`; it hashes the presented token and checks access expiry, session expiry/revocation, active account and 18+ eligibility. Never create a parallel JWT scheme.
- Send credentials only in the Socket.IO auth payload over WSS, never in query strings, room names or logs. Never trust user ID, role, membership, sender name, or verification badge from socket payload.
- Bind the socket to the returned server-side userId/sessionId. Revalidate the session before every send, subscription change and sensitive fan-out; also run a bounded periodic revalidation (maximum 30 seconds). Close the socket immediately when validation fails. A future revocation event can accelerate closure but must not replace the database check, because the current session service does not publish a durable revocation event.
- Join server-authorized rooms only after active-account and active-membership checks. Recheck membership for each send and immediately before fan-out; removal/leave must promptly revoke room access. Client-supplied room names are never authorization.
- Reuse the same service policy as HTTP: 18+, blocks, no-links, moderation restrictions, throttling and payload limits.

## Durable delivery and recovery
- Message write and outbox event commit in one database transaction.
- PostgreSQL NOTIFY is a wake-up hint only; outbox is authoritative and survives restarts.
- Workers claim pending rows with FOR UPDATE SKIP LOCKED, short leases and unique lock tokens. Mark published only after broker acceptance. Retry transient errors with bounded exponential backoff; dead-letter after bounded attempts and alert.
- Outbox payload contains conversation ID, message ID and timestamp only. Redis Pub/Sub subscriber count greater than zero confirms broker fan-out acceptance only; it is not an acknowledgement that a gateway processed the event or that every client received it.
- Treat Pub/Sub as a low-latency hint. Clients fetch message content through the membership-authorized API; never broadcast message bodies to stale or unauthorized rooms.
- Clients persist last acknowledged message cursor per conversation and request bounded catch-up after reconnect. Cursor ordered by (created_at,id), checked against active membership. HTTP history remains authoritative for missed events.
- Duplicate publish attempts are possible; consumers deduplicate by eventId/messageId. Do not promise exactly-once or guaranteed end-to-end socket delivery.
- Keep HTTP history as recovery and fallback.

## Scale and operations
- Stateless gateway instances; Redis Socket.IO adapter only when multiple gateway instances exist.
- Redis is transient fan-out/presence, never the durable message store.
- Enforce per-account/per-connection quotas, payload caps, heartbeat/timeouts, connection caps and origin allow-lists.
- Presence is ephemeral with TTL and must respect privacy settings.
- Monitor connection counts, auth failures, denied room joins, event lag, outbox age, retries, reconnects and fan-out latency.
- Load test fan-out and reconnect storms before feature-flag activation.

## Rollout gates
1. Cursor pagination and read receipts are implemented; retain their membership checks as the recovery authority.
2. Worker and bounded retry/dead-letter path are implemented; database tests cover concurrent claims, lease recovery, backoff and dead-letter retention. Add crash-after-publish, Redis-outage and graceful-shutdown tests before enabling the worker.
3. Implement gateway auth by reusing SessionService, plus session revalidation, room/membership revocation, block/restriction checks and origin/connection quotas.
4. Add Redis adapter and multi-instance tests only when isolated staging infrastructure exists.
5. Keep Config.USE_FAKE_CHAT=true until HTTPS staging, security review and owner approval. No production rollout is authorized by this design.