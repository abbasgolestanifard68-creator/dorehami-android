# Messaging security review — 2026-12-07

## Scope and evidence
Read-only code review of feature branch feat/backend-messaging-foundation-2026-12-06: NestJS messaging controller/service, migrations 027–031, Android chat repository/screens, app bootstrap and integration tests. No production systems, live database or user data were accessed.

## Controls already present
- HTTP messaging routes require AccessTokenGuard; identity comes from verified request context.
- Active account and server-side age eligibility are checked.
- Reads and sends require active membership; removed members are denied by membership checks.
- Direct conversations are unique per unordered account pair; bidirectional blocks are checked on create/read/send.
- Message length is capped at 4,000 characters; links/domains/email/IPv4 patterns are rejected.
- Send/create/report endpoints have route-level throttles; global throttling supports Redis storage.
- Moderation restrictions are checked before send; reports alone do not automatically punish.
- Sender verification derives from active owner role, never client input.
- Notifications are server-scoped and cross-account reads are denied.
- Helmet, strict DTO validation, CORS allow-list and production Swagger suppression are configured.

## Findings and follow-up
1. Group lifecycle was incomplete: groups could be created but not managed. Add member list/add/remove/leave/rename/ownership-transfer with transactional audit events.
2. No realtime transport: no gateway, durable fan-out worker or reconnect cursor. Keep chat on HTTP until gateway auth, outbox, revocation and recovery tests pass.
3. No durable unread/read state: conversation list currently returns constant unread count. Define per-member read cursor and idempotent read receipts before showing real unread counts.
4. Message history pagination is fixed to latest 100. Implement opaque cursor pagination using (created_at,id) and enforce membership on every page.
5. Membership revocation race needs explicit tests. Serialize send/read against leave/remove using row locks and verify removed members cannot read/send after commit.
6. Link detection is pattern-based. Add tests for Unicode domains, punycode, obfuscated URLs, IP variants and false positives without relaxing the no-link rule.
7. Before realtime enablement add session revocation, per-socket quotas, payload caps, origin validation, membership rechecks and reconnect abuse tests.

## Immediate hardening
- Group-management service serializes group changes by locking the conversation row; membership changes and audit events share a transaction.
- Group owner cannot leave or be removed until ownership is transferred. Only owner transfers ownership; admins cannot remove owners/admins.
- Group size is capped at 100 active members. Rejoining reactivates the historical membership row with a new joined timestamp.
- Realtime design uses a durable outbox as source of truth and PostgreSQL NOTIFY only as a wake-up hint. Outbox payload contains identifiers only; clients fetch content through membership-authorized HTTP.

## Explicit non-actions
No live migrations, production/staging deployment, feature-flag activation, payments, role assignments or changes to main were performed. External hosting, TLS termination, secrets management and production DB permissions remain outside this code-only review and require staging evidence.