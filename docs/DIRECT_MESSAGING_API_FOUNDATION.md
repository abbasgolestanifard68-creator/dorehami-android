# Direct messaging API foundation

Status: first authenticated direct-message API slice is implemented in this branch. It is not deployed, and Android still uses Fake Chat.

## Implemented endpoints

All routes are under `/v1` and require a valid `Authorization: Bearer <access-token>`.

| Method and path | Behavior |
|---|---|
| `GET /messaging/privacy` | Read the caller's private-message visibility setting; default is `everyone`. |
| `PATCH /messaging/privacy` | Update `privateMessageVisibility` to `everyone`, `friends_only`, or `nobody`. |
| `POST /messaging/direct` | Create or return the unique direct conversation. Body: `recipientUserId` (UUID). |
| `GET /messaging/conversations` | List the caller's active direct conversations, excluding blocked pairs. |
| `GET /messaging/conversations/{conversationId}/messages?after=0&limit=50` | Read a bounded ascending page after a sequence cursor. Limit is 1–100. |
| `POST /messaging/conversations/{conversationId}/messages` | Send a text message. Body: `clientMessageId`, `body`. |
| `POST /messaging/conversations/{conversationId}/read` | Advance the caller's read cursor. Body: `sequence`. |

## Response fields

- Conversation list items expose `id`, `type`, `title` (the other participant's display name, falling back to username), `lastMessage`, `lastMessageAt`, `lastMessageSequence`, `lastReadSequence`, and `unread` (incoming messages after the caller's read cursor).
- Message items expose `id`, `conversationId`, `sequence`, `senderUserId`, `text`, `mine`, and `createdAt`.
- A successful send returns the same message shape with `mine: true`; `duplicate` indicates an identical idempotent retry.

## Security and consistency

- The authenticated session supplies the sender ID; clients cannot choose it.
- Both accounts must be active and age-eligible to create/send.
- Either-direction block suppresses direct conversation creation, sending, listing, and history access.
- Recipient privacy is rechecked on create and every send: `everyone`, `friends_only`, or `nobody`. `friends_only` requires an accepted friendship.
- Pair advisory locks serialize direct-message creation, sends, history reads, and friend block/unblock operations. Account rows and the conversation row are locked in a consistent order for sends.
- Direct conversations use a canonical participant pair and a unique partial index.
- Conversation row locking allocates monotonically increasing message sequence numbers.
- `clientMessageId` is unique per sender and conversation. Identical retries return the existing message; reusing the key with different content returns conflict.
- Read cursors are monotonic and cannot advance beyond the latest allocated sequence.
- Text is limited to 4,000 characters. External URL forms (`http://`, `https://`, `www.`), bare public domains, IPv4/IPv6 address links, email addresses containing domains, and non-allowlisted URI schemes are rejected. Only strict allowlisted Dorehami URI forms are accepted by the parser; parsing does not authorize resource preview or navigation.
- Every conversation endpoint in this first slice is direct-only. Group/channel records may exist in the schema, but their APIs and write permissions are intentionally unavailable.

## Not implemented / not enabled

- Android/iOS API integration; Fake Chat remains enabled.
- WebSocket/live delivery, push notifications, delivered/read receipts to the other participant, typing/presence.
- Media attachments, voice messages, calls, end-to-end encryption, reporting/moderation workflows.
- Group/channel create, invite, membership, role, and channel-posting APIs.
- Resource-level preview/navigation authorization for internal links.
- Staging deployment and PostgreSQL end-to-end tests against an isolated running service.

No migration has been run against any shared, staging, or production database. This branch is a reviewable proposal only; do not merge or deploy before the missing authorization and integration tests are completed.
