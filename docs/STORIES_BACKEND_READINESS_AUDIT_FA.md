# Stories Backend Readiness Audit and Implementation Gates

Audit date: 2026-12-28. This is a read-only status assessment and implementation plan; it does not claim that Stories is implemented or enabled.

## Product contract retained

- Stories appear in the horizontal rail beneath the three home tabs and above the content list on Private Chat, Groups, and Tickets tabs.
- A story expires 24 hours after successful server publication.
- Only mutual accepted in-app friends may discover and view stories. One-way relationships do not qualify.
- Either-direction block, removed friendship, expired story, or unavailable account suppresses future access.
- Unauthorized users must not learn that a story exists through feed rows, counts, viewer lists, media URLs, or error differences.
- Story retention is independent of chat and group-message retention.
- The Android surface must remain an honest placeholder/loading/error state until real API integration passes staging gates.

## Verified backend foundations

- The current backend has a NestJS `FriendsModule`, authenticated controller, and service for accepted friendships, incoming/outgoing requests, removal, and directional blocks.
- Migration `017_friendships_privacy.sql` creates `friendship_requests`, `user_blocks`, and `user_privacy_settings`. Accepted edges are indexed in both directions. The schema comment explicitly requires Stories to use accepted rows and recheck blocks at read time.
- The Friends service's friend-list query excludes either-direction blocks and inactive users. Relationship mutations use pair advisory locks and deterministic participant-row locking.
- The current account model is username/password with server-side age eligibility and optional device-bound biometric sign-in. Legacy phone OTP endpoints are retired; Stories must not depend on SMS/phone discovery.
- Backend health endpoints exist, but readiness currently verifies PostgreSQL only. Story worker/scanner/object-storage dependencies need independent health/alert coverage.

## Remaining Stories implementation blockers

1. No production Stories module/controller/service is enabled in the backend API. Existing story-related helper files or mobile placeholders are not proof of a complete feature.
2. No dedicated additive Stories schema has been applied/verified for upload intents, publication state, views, expiry, and exact object-version deletion queue.
3. Private object-storage signing used by other evidence flows is not automatically a complete Stories upload pipeline. Stories require owner-bound, one-time upload intents, exact version pinning, completion verification, quarantine, and scan status.
4. The existing evidence scanner allowlist is not a video security pipeline. Initial Stories launch must be image-only unless a separate video parser/scanner/transcoder is implemented and tested.
5. A reliable scheduled expiry/deletion worker, retry queue, and alerting are required. Feed/media reads must enforce expiry even if the worker is delayed or unavailable.
6. The Android Stories rail is not connected to a fully tested live backend flow; it must remain disabled/placeholder until all server and staging gates pass.

## Target schema (additive migration only)

### stories
- UUID id; owner_user_id; status (`upload_pending`, `pending_scan`, `scanning`, `published`, `rejected`, `expired`, `deleted`); opaque object_key; exact object_version_id; allowlisted media_type; size_bytes; created_at; published_at; expires_at; deleted_at.
- Published records require object version ID, successful validation, and `expires_at = published_at + interval '24 hours'` using server/database time.
- Unique object key and indexes for owner/status, feed owner/expiry, and expiry cleanup.

### story_upload_intents
- UUID id; story_id; owner_user_id; expected content type/size; object key; expiry; consumed_at; creation timestamp.
- Single-use, owner-bound, short-lived (maximum five minutes), and rate-limited. Completion must verify the exact object version, byte size, checksum when supported, and detected content signature.

### story_views
- story_id; viewer_user_id; viewed_at; unique(story_id, viewer_user_id).
- Record a view only after authorization and successful media access issuance. Viewer list is owner-only.

### story_cleanup_queue
- story_id; exact object key and version ID; retry_count; next_retry_at; last_error_code; deleted_at.
- Delete exact object versions. Mark terminal deletion only after provider confirmation. Retry idempotently with bounded backoff.

## Required API contract

- `GET /v1/stories/feed`: cursor-paginated, grouped by owner, only published/unexpired stories of current mutual accepted friends. Return safe metadata only; never return object keys, versions, or signed URLs.
- `POST /v1/stories/upload-intents`: authenticated owner only; image allowlist, server quotas, single-use intent, private presigned PUT, no client-selected key.
- `POST /v1/stories/:id/complete`: owner only; idempotent; HEAD exact version and verify size/type/checksum before pending scan.
- `GET /v1/stories/:id/media`: re-check status, expiry, accepted friendship in either direction, account state, and either-direction block on every request; return a short-lived signed URL (target <=60 seconds) for exact clean version or a controlled streaming response.
- `GET /v1/stories/:id/viewers`: owner only; unique authorized viewers and privacy-safe metadata.
- `DELETE /v1/stories/:id`: owner-only soft delete followed by version-aware asynchronous physical deletion.

## Authorization query invariant

At every feed/media/viewer access, require a published story with `expires_at > now()`, active owner and viewer, and an accepted friendship row in either direction. Reject if a block exists in either direction. Relationship removal and block changes must affect the very next read; do not rely on cached membership without reliable invalidation.

Do not reveal existence through different 403/404 behavior. For unauthorized, removed, blocked, expired, rejected, or unknown story IDs, return the same externally observable not-found response where practical. Do not record view rows before authorization.

## Media security and privacy

- Private bucket only; no public ACL/policy; TLS; encryption at rest where supported.
- Server-generated random object keys; object versioning required; fail closed if exact version ID is unavailable.
- Upload intent <=5 minutes, single use; signed content-type and checksum headers where provider supports them.
- Image-only initial release: JPEG, PNG, WebP. Verify magic bytes and safely decode/re-encode or strip metadata; reject malformed/polyglot/oversized files.
- Quarantine until malware scan completes. Scanner outage, timeout, or unknown result must fail closed; no publication.
- Signed GET URL target <=60 seconds, exact version, `Cache-Control: private, no-store`; never log signed URLs.
- Do not add video until a separate parser, AV scanning, metadata stripping, transcode, duration/dimension limits, and resource-isolation plan passes security review.

## Delivery sequence

1. Add Stories schema in a separate migration and verify fresh DB plus repeated migration idempotency on PostgreSQL.
2. Implement a small authorization service/query using the existing Friends schema; add integration tests for accepted, pending, removed, blocked-both-directions, inactive-account, and concurrent relationship mutation cases.
3. Implement image upload-intent, exact-version completion, quarantine and scan state using a provider adapter; keep routes feature-flagged off by default.
4. Implement feed with opaque cursor pagination, owner grouping, expiry filter, and no storage identifiers in responses.
5. Implement media authorization, owner-only viewers, deletion and retryable exact-version cleanup worker.
6. Add account/device/IP throttling, audit events, metrics, scanner/storage outage tests, and no-secret logging tests.
7. Connect Android repository and rail behind a disabled-by-default feature flag; keep placeholder until staging end-to-end tests pass.
8. Run concurrency, abuse, revocation, replay, cleanup-retry, >1,000-user load, and physical Android tests before enabling.

## Acceptance tests (must pass)

- Non-friend, one-way pending friend, removed friend, and either-direction blocked user cannot discover or fetch media.
- Accepted mutual friends can see only published, unexpired story metadata.
- Removing friendship or creating a block immediately prevents the next media URL issuance.
- Feed pagination cannot skip/duplicate items under new story publication and expiry; cursor is opaque and server-validated.
- Story expiry is enforced by reads even if cleanup worker is stopped.
- Unauthorized view does not create a `story_views` row.
- Owner can view unique viewers; another friend cannot enumerate viewer identities.
- Upload intent replay, owner substitution, object-key substitution, wrong object version, missing version, MIME spoofing, oversized object, checksum mismatch, scanner outage, and storage outage all fail closed.
- Deletion is exact-version, idempotent, retryable, and never deletes an object still referenced by another live record.
- No story object key, signed URL, phone number, private profile field, or media content is written to logs.

## Release boundary

Stories remains not production-ready until the API, schema, storage, scanner, worker, authorization, Android integration, and staging tests above are complete. Do not merge, enable feature flags, run live migrations, or deploy Production without the owner's explicit approval.