# Database migrations

Migrations are ordered SQL files named NNN_description.sql. The backend migration runner executes each file in its own transaction and records it in schema_migrations. Migration files must not contain their own BEGIN/COMMIT statements.

Run locally against a disposable database first:

```sh
cd backend
npm run migrate
```

Production migration execution requires a reviewed change, backup and explicit owner approval.

## Chat attachment retention

- `015_chat_media_retention.sql` adds server-time expiry rules: direct attachments expire 24 hours after the first complete, server-confirmed recipient content delivery; group attachments expire 6 hours after message creation.
- `016_chat_attachment_deletion_queue.sql` adds retry state for physical, version-pinned object deletion.
- The messaging worker is dormant unless database and private object-storage configuration are present. It never issues an unversioned delete.
- The direct-chat timer must be recorded through `record_chat_attachment_delivery` only after the API confirms a complete response stream and matching delivered-byte count. A client acknowledgement or presigned URL issuance is not sufficient.
- Configure `CHAT_MEDIA_CLEANUP_INTERVAL_MS` (5,000–300,000; default 30,000) to tune cleanup polling.
- Expiry blocks access at the API boundary as soon as `expires_at` is reached; `expired_at` is recorded only after object deletion succeeds.

## Friendships and privacy

- `017_friendships_privacy.sql` adds in-app friendship requests, directional blocks and friend-request visibility.
- `018_friend_request_visibility_length.sql` widens the visibility column to `varchar(32)` so it can store `friends_of_friends` without truncation.
- New accounts and accounts without a settings row use `everyone` as the friend-request visibility default.
- Only accepted, non-blocked relationships qualify as mutual friends for future Stories access.
- Applying migrations to a live database requires the normal reviewed migration, backup and explicit owner approval.

- `019_user_profile_fields.sql` — نام، نام خانوادگی، جنسیت و آیدی اختیاری اینستاگرام؛ شاخص یکتایی case-insensitive برای آیدی اینستاگرام.

## Subscription and acquisition-manager finance

- `020_subscription_referral_finance.sql` adds acquisition links/attributions, subscription orders, payment transaction and webhook idempotency records, refunds, an append-only referral commission ledger, and manager invoice headers/lines.
- The manager share default is 50%; the product-default manager deduction is 10% (1,000 basis points) of the manager's gross share. This is a configurable product calculation snapshot, not a declaration of statutory VAT or final income-tax liability.
- VAT is stored separately when applicable. The backend must calculate the commission base and all amounts server-side; client-submitted amounts are never authoritative.
- The ledger blocks UPDATE/DELETE. Corrections and refunds must be new linked ledger rows. Each ledger row may be attached to no more than one invoice line.
- The migration is additive and is not run on application startup. Run it only against a disposable/test database first. Production execution requires a reviewed change, verified backup/restore point and explicit owner approval.
- This schema alone does not activate payments, webhooks, entitlements, invoice generation, access control or PDF/Excel reports; those require backend services, authorization policies and integration tests.

## Role-based access control

- `021_role_capabilities_assignments.sql` adds system roles, explicit role-to-capability grants, auditable user-role assignments, and immutable assignment history with one-way revocation.
- `022_role_revocation_audit.sql` records the authenticated revocation actor and mandatory reason; revocation remains a one-way update.
- `023_single_confirmed_payment_per_order.sql` enforces at most one confirmed payment transaction per subscription order while preserving failed/pending attempts.
- `024_payment_sandbox_and_map_entitlements.sql` adds versioned map subscription plans, per-order plan-price snapshots, idempotent checkout keys, provider checkout metadata, and one entitlement row per paid order. All plans are disabled by default; VAT and the explicitly approved commission base are separate fields, and the base is never derived automatically from VAT. No real provider or free-plan flow is activated by this migration.
- `025_immutable_map_subscription_plan_versions.sql` prevents plan price/VAT/commission-base edits and deletion. An enabled version can only be retired; a price change creates a new version.
- `026_money_units_and_paid_plan_terms.sql` documents `IRR` amounts as Rial (not Toman) at the database boundary and constrains supported paid map subscription terms to 3 and 6 months.
- Existing and future accounts receive only the low-privilege `member` role. The migration does not assign `owner`, `finance_manager` or `acquisition_manager` to any account.
- `finance_manager` is read/report/control-only; it receives no price-change, refund, payout, bank, or role-assignment capability.
- `acquisition_manager` receives self-scoped finance capabilities only. Endpoint services must enforce the manager scope in SQL, not merely hide fields in the UI.
- The owner-only `/v1/admin/access/role-assignments` API can assign or revoke only `finance_manager` and `acquisition_manager`; it cannot grant or revoke the `owner` role.
- The initial owner is assigned only through the explicit `npm run bootstrap:owner` command, requiring a target account UUID and confirmation phrase. Production requires a second explicit approval phrase. The script aborts if an active owner already exists and is never run at application startup.
- Payment processing is disabled by default. The current `sandbox` adapter is a non-production test double that uses HMAC-signed JSON events and a `sandbox://` checkout reference; it never charges money. `PAYMENTS_MODE=sandbox` requires a 32-character secret and is rejected in Production.
- The authenticated `POST /v1/map-subscriptions/checkout` route reads price/duration from an enabled server-side plan and requires `Idempotency-Key`. The public `POST /v1/payments/webhooks/sandbox` route verifies the exact raw body, stores an idempotent receipt, confirms the order/payment, writes the sale ledger and activates a one-per-order map entitlement. No plan is seeded or enabled by this migration.


## Private and group messaging

- `027_conversations_messages.sql` adds direct/group conversations, membership history and text-only messages. It is additive and is not run automatically at application startup.
- Authenticated API routes list conversations, create direct conversations, create groups, read message pages of up to 100 items using an opaque message-ID cursor and send text messages. Reads and sends require active membership and an active 18+ account.
- Direct conversations are unique per unordered account pair; both-direction blocks prevent creating, reading or sending in a private conversation.
- URLs, domains, email addresses and IPv4 literals are rejected in message text, in line with the no-links product rule.
- The server derives the verified sender flag from an active `owner` role assignment. Client payloads cannot set or override it.
- `028_message_sending_restrictions.sql` adds the dedicated moderator role/capabilities and auditable, time-bounded messaging restrictions. Only active owner/moderator assignments can create or lift restrictions.
- `029_message_moderation_reports.sql` adds user-submitted reports and immutable, reasoned decisions. Reports alone never punish an account; only distinct messages with confirmed decisions count toward the three-violation threshold.
- `030_message_moderation_appeals.sql` adds one appeal per confirmed report. Only the reported account can appeal. An independent active owner/moderator (not the original decision maker) must decide with a reason.
- An overturned report is excluded from the confirmed-violation count. If the count falls below three, active restrictions created by the threshold workflow are automatically lifted and audited. Manual restrictions without a source report are not automatically lifted.
- This remains a text-only foundation. Media/voice and realtime transport remain separate follow-up work. Migrations 032–034 now provide group administration, durable outbox events, per-member read cursors and cursor-paged history.
- `034_conversation_read_receipts.sql` adds a monotonic per-member read cursor tied by composite foreign keys to an active conversation membership and a message in that same conversation. Unread counts are computed from messages newer than the member's cursor; a sender's message is marked read only after every other active member has advanced past it.
- Message history uses a stable `(created_at, id)` cursor, with validated page sizes from 1 to 100. A cursor must identify a message in the same conversation; no arbitrary offset pagination is used.
- No migration has been applied to a live database, no chat feature flag has been enabled, and no Production deployment has occurred.


## Group management and realtime outbox

- 032_group_membership_audit.sql adds a transactional audit trail for member additions/removals, member exits, group title changes and ownership transfers. Group management is owner/admin gated; only the owner can transfer ownership. The owner must transfer ownership before leaving; group capacity is 100 active members.
- 033_messaging_outbox.sql adds an identifier-only transactional outbox and a database trigger for message-created events. The outbox row commits with the message. PostgreSQL NOTIFY is a wake-up hint only; no worker, WebSocket gateway, push delivery or external fan-out is enabled by this migration.
- Group administration routes require active authenticated membership. Removed/left users lose access through the existing membership checks. Audit events are written in the same transaction as the membership mutation.
- Apply migrations 032, 033 and 034 only to disposable/test databases first. No live database migration is authorized by this branch.
