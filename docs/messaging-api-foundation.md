# Messaging API foundation

Status: draft implementation in PR #64; not deployed and not enabled in the Android app.

## Authentication

All routes require an active bearer access token. The server derives the user ID from the authenticated session; clients cannot choose the sender identity.

## Routes

- `GET /v1/conversations` — list conversations for the authenticated active 18+ account.
- `POST /v1/conversations/direct` — create or return the unique private conversation for `{ "username": "..." }`.
- `POST /v1/conversations/groups` — create a group using `{ "title": "...", "memberUsernames": ["..."] }`. The creator is automatically the group owner; up to 99 additional usernames are accepted.
- `GET /v1/conversations/:conversationId/messages` — read the latest 100 messages; membership is checked on the server.
- `POST /v1/conversations/:conversationId/messages` — send `{ "text": "..." }`; membership and account eligibility are checked server-side.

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

## Explicitly not included yet

- The Android feature flag remains `Config.USE_FAKE_CHAT = true`; the app does not call the live API by default.
- Moderation-confirmed temporary sending restrictions are not yet wired into this new send path. Do not enable this API for real users until moderation enforcement is integrated.
- No profanity/insult classifier or moderator decision workflow is added here.
- No image, voice, file or video messages; no attachment storage or retention behavior is changed.
- No realtime transport, push notifications, delivery/read receipts, typing indicators or cursor pagination.
- Group administration, invitations, membership removal/leave and group role permissions remain future work.
- No database migration has been applied to a live environment and no Staging/Production deployment has occurred.

## Next acceptance gates

1. Integrate the existing moderation decision/restriction policy before any live send path is enabled.
2. Add API integration tests for direct/group creation, member-only reads, blocks, 18+ eligibility, no-link policy and owner badge anti-spoofing/revocation.
3. Complete group administration and cursor pagination.
4. Connect Android create/open flows and error handling.
5. Run full Android/backend CI and end-to-end tests against a disposable Staging environment.
6. Only then consider switching the feature flag, with explicit deployment approval.
