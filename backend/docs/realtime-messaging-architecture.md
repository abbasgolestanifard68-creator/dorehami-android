# Dorehami realtime messaging architecture

## Current state
The current API is authenticated request/response messaging. No WebSocket gateway, push delivery, presence service, or realtime worker is enabled. Keep HTTP as the client transport until a separately reviewed rollout.

## Proposed transport
- NestJS WebSocket Gateway with Socket.IO over TLS/WSS, behind a transport interface.
- Authenticate handshake with existing short-lived access token. Never trust user ID, role, membership, sender name, or verification badge from socket payload.
- Bind socket to authenticated session/user; reject expired or revoked sessions and close sockets on logout/session revocation.
- Join server-authorized rooms only after active-account and active-membership checks. Recheck membership for each send and before fan-out; removal/leave must promptly revoke room access.
- Reuse the same service policy as HTTP: 18+, blocks, no-links, moderation restrictions, throttling and payload limits.

## Durable delivery and recovery
- Message write and outbox event commit in one database transaction.
- PostgreSQL NOTIFY is a wake-up hint only; outbox is authoritative and survives restarts.
- Workers claim pending rows with FOR UPDATE SKIP LOCKED, short leases and unique lock tokens. Mark published only after broker acceptance. Retry transient errors with bounded exponential backoff; dead-letter after bounded attempts and alert.
- Outbox payload contains conversation ID, message ID and timestamp only. Client fetches content through membership-authorized API; do not broadcast message bodies to stale or unauthorized rooms.
- Clients persist last acknowledged message cursor per conversation and request bounded catch-up after reconnect. Cursor ordered by (created_at,id), checked against active membership.
- Delivery is at-least-once; clients deduplicate by message UUID. Do not promise exactly-once network delivery.
- Keep HTTP history as recovery and fallback.

## Scale and operations
- Stateless gateway instances; Redis Socket.IO adapter only when multiple gateway instances exist.
- Redis is transient fan-out/presence, never the durable message store.
- Enforce per-account/per-connection quotas, payload caps, heartbeat/timeouts, connection caps and origin allow-lists.
- Presence is ephemeral with TTL and must respect privacy settings.
- Monitor connection counts, auth failures, denied room joins, event lag, outbox age, retries, reconnects and fan-out latency.
- Load test fan-out and reconnect storms before feature-flag activation.

## Rollout gates
1. Add cursor pagination and read/delivery receipt semantics.
2. Implement and test outbox worker and dead-letter monitoring.
3. Implement gateway auth, session revocation and membership revocation tests.
4. Add Redis adapter and multi-instance tests only when staging exists.
5. Keep Config.USE_FAKE_CHAT=true until HTTPS staging, security review and owner approval. No production rollout is authorized by this design.