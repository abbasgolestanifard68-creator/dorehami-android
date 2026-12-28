# User messaging persistence foundation

Status: schema proposal implemented as an additive migration; API and Android integration are not implemented or enabled.

## Scope
- Introduces separate persistence for direct conversations, groups, and channels.
- Keeps customer-support tickets and support-chat tables independent.
- Supports active membership, owner/admin/member roles, read cursors, and mute-until metadata.
- Adds a server-side private-message visibility setting (`everyone`, `friends_only`, `nobody`) with the approved `everyone` default for existing and new users.
- Stores text messages only in this phase; attachment/media delivery is out of scope.
- Uses per-sender client message IDs for idempotent retries and monotonically increasing conversation sequence numbers.
- Makes message history append-only at the database layer.

## Required API invariants before activation
1. Authenticate every endpoint with the existing access-token guard; derive sender identity only from the authenticated session.
2. In a single transaction, lock the conversation row, verify active membership, verify the sender account is active and age-eligible, and re-check blocks/privacy rules before reading or writing. For direct messages, enforce the recipient's current `private_message_visibility` on every incoming send: `everyone` permits any unblocked sender, `friends_only` requires an accepted friendship, and `nobody` rejects incoming messages. Either-direction blocks always reject.
3. For direct conversations, canonicalize the participant pair and create exactly one conversation for that pair. Do not silently create a new direct conversation when either party has blocked the other.
4. For group/channel sends, require active membership; restrict role changes, member removal, title changes, and channel posting to authorized owner/admin roles. Channel read access and channel posting permission must be distinct.
5. Apply `parseInternalDorehamiLink` to any URI-like token in message text. Reject external URLs and malformed internal links. Parsing does not grant resource access: resolve each internal target and authorize preview/navigation separately.
6. Allocate sequence numbers transactionally; enforce unique `(conversation_id, sequence)`; return the original persisted message for an identical idempotent retry and return conflict if the same client ID is reused with different content.
7. Paginate history by opaque/cursor sequence, never by unbounded offset. Re-check membership on every page.
8. Advance `last_read_sequence` monotonically and only up to the latest sequence visible to that member.
9. Add rate limits, audit events for membership/role changes, and tests for blocked pairs, non-members, removed members, channel read-vs-post, replay, and concurrent sends.
10. Do not switch Android away from Fake Chat until isolated PostgreSQL end-to-end tests and a staging device test pass.

## Deliberate non-goals
- No API routes, WebSocket gateway, push delivery, media uploads, encryption-at-rest claims, or client feature flag changes.
- No migration is run against any live or shared database by this PR.
- The migration is additive and is not evidence that a staging or production database has been migrated.
