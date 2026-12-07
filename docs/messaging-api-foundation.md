# Messaging API foundation

Status: draft implementation in PR #64; not deployed and not enabled in the Android app.

## Authentication

All routes require an active bearer access token. The server derives the user ID from the authenticated session; clients cannot choose the sender identity.

## Routes

- `GET /v1/conversations` — list conversations for the authenticated active 18+ account.
- `POST /v1/conversations/direct` — create or return the unique private conversation for `{ "username": "..." }`.
- `POST /v1/conversations/groups` — create a group using `{ "title": "...", "memberUsernames": ["..."] }`. The creator is automatically the group owner; up to 99 additional usernames are accepted.
- `GET /v1/conversations/:conversationId/messages?limit=50&before=<message-uuid>` — read a page of up to 100 messages. Omit `before` for the newest page; pass the returned `nextCursor` to fetch older messages. The cursor must belong to this conversation.
- `POST /v1/conversations/:conversationId/messages` — send `{ "text": "..." }`; membership and account eligibility are checked server-side.
- `GET /v1/notifications` — list the authenticated account's latest 50 in-app notifications and unread count.
- `POST /v1/notifications/:notificationId/read` — mark one notification as read; notifications belonging to another account are indistinguishable from missing IDs.
- `POST /v1/notifications/read-all` — mark all notifications belonging to the authenticated account as read.

## Message response fields

- `id`, `text`, `senderUserId`, `senderUsername`, `mine`, `createdAt` (Unix milliseconds), `status`, `senderIsVerified`.
- `senderIsVerified` is derived only from an active `owner` role assignment. It is never accepted from a request body. Finance and acquisition roles do not imply this badge.
- The Android parser consumes sender identity and verification state; the message bubble displays the blue mark only when the server returns `senderIsVerified: true`.

## Security and policy in this foundation

- Account must be active and have server-verified 18+ eligibility.
- Every read and send requires current conversation membership.
- Direct conversations are unique for an unordered pair of users.
- Either-direction user blocks prevent creating, reading or sending in a direct conversation.
- URLs, registered domains, email addresses and IPv4 literals are rejected in message text.
- Global and endpoint-specific throttling applies.
- SQL uses parameterized queries; membership and verification are derived server-side.

## Durable moderation notifications

- Migration `031_user_notifications.sql` creates a durable per-account inbox with an idempotency key, typed payload, creation timestamp and read timestamp.
- Report decisions create a notification for the reporter. Confirmed reports also notify the affected account without disclosing the reporter's identity.
- Appeal decisions notify the appellant with the final outcome.
- Notification inserts occur inside the same database transaction as the moderation decision, so a failed decision cannot leave a misleading notification.
- Inbox reads and read-state mutations are scoped to the authenticated account. The API does not expose a caller-supplied user ID.
- Android now has a notification inbox entry in the navigation drawer, with unread count, read-one and read-all actions. The screen consumes the authenticated API; CI for this latest UI commit is pending.
- This is in-app persistence only; no external push provider, device token, or background delivery is configured.

## Explicitly not included yet

- The Android feature flag remains `Config.USE_FAKE_CHAT = true`; the app does not call the live API by default.
- The send service checks active, time-bounded moderation restrictions before accepting a message. The report/decision/appeal workflow and restriction lifecycle are implemented; end-to-end staging verification remains a release gate.
- No automated profanity/insult classifier is enabled; policy decisions remain an auditable moderator workflow.
- No image, voice, file or video messages; no attachment storage or retention behavior is changed.
- No realtime transport, external push notifications, typing indicators or presence service.
- Group administration is implemented in the feature branch; invitations and invitation links remain future work.
- No database migration has been applied to a live environment and no Staging/Production deployment has occurred.

## Next acceptance gates

1. Integrate the existing moderation decision/restriction policy before any live send path is enabled.
2. Add API integration tests for direct/group creation, member-only reads, blocks, 18+ eligibility, no-link policy and owner badge anti-spoofing/revocation.
3. Complete Android notification inbox, group administration, pagination and read-receipt CI verification.
4. Connect Android create/open flows and error handling against a disposable Staging environment.
5. Run full Android/backend CI and end-to-end tests against a disposable Staging environment.
6. Only then consider switching the feature flag, with explicit deployment approval.


## Group administration (migration 032)

All routes require an authenticated access token and active membership. Group UUIDs must be valid UUIDs. The authenticated actor is derived from the token; no actor/user ID is accepted in the request body.

| Method | Route | Permission / behavior |
| --- | --- | --- |
| GET | /v1/conversations/:conversationId/members | Any active group member; returns active usernames, roles and join timestamps |
| POST | /v1/conversations/:conversationId/members | Owner/admin; JSON body username; adds or reactivates a member; max 100 active members |
| DELETE | /v1/conversations/:conversationId/members/:username | Owner/admin; owner cannot be removed; admin cannot remove owner/admin |
| POST | /v1/conversations/:conversationId/leave | Member/admin may leave; owner must transfer ownership first |
| PATCH | /v1/conversations/:conversationId/title | Owner/admin; JSON body title, 1–80 characters |
| POST | /v1/conversations/:conversationId/transfer-owner | Owner only; JSON body username of an active group member; previous owner becomes admin |

Every mutation locks the group row to serialize concurrent administration and writes an audit event in the same transaction. A removed or departed member loses access to subsequent reads and sends; historical membership remains in the database.

## Realtime event foundation (migration 033)

Every inserted message creates a durable messaging_outbox row in the same database transaction. The payload contains conversationId, messageId and createdAt only; it never includes message text. PostgreSQL channel dorehami_message_events sends an identifier-only wake-up hint after commit. The outbox remains authoritative and no realtime worker, WebSocket gateway, push delivery or presence feature is enabled yet.


## Read receipts and message history (migration 034)

- `POST /v1/conversations/:conversationId/read` accepts `{ "messageId": "<uuid>" }`. The server derives the reader from the access token, checks active membership, and verifies that the message belongs to the same conversation.
- Each member has one monotonic read cursor. Replaying an older read request cannot move the cursor backwards.
- Conversation list `unread` counts incoming messages newer than the member's read cursor. A sender's message status becomes `read` only after every other active member has advanced their read cursor past that message.
- `GET /v1/conversations/:conversationId/messages` returns `messages`, `hasMore`, and `nextCursor`. Ordering uses `(created_at, id)` to remain deterministic when timestamps collide; page sizes are validated to 1–100.
- Cursor UUIDs are validated and must identify a message in the same conversation. Membership and direct-block checks run for every page request.
- Android now marks the newest loaded message as read when a conversation is opened and can request older pages. The fake repository remains local-only while the feature flag is enabled.
