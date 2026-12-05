# Stories — Backend Design and Delivery Plan

## Product contract

- Stories are shown in the horizontal rail directly below the three home tabs and above the content list.
- The rail is present on the Private Chat, Groups, and Tickets tabs. Stories are not duplicated in the bottom navigation.
- A story expires 24 hours after the server records successful publication, not after first view.
- Only mutual in-app friends/approved reciprocal contacts may discover or view a story. A one-way follow/contact is not sufficient.
- No story, viewer, media URL, or existence signal may be returned to an unauthorized account.
- Story creation and viewing are separate from chat retention. Story TTL is 24 hours after successful publication. The separately approved group-content retention is 24 hours from server-recorded send/creation time; neither policy is implemented by a cleanup worker in current main.
- The UI must show an honest empty/loading/error state. Never fabricate story cards, viewers, or counts.

## Existing dependencies and blockers (verified against current main)

1. Current NestJS main contains health/version, authentication/session and friendship/privacy modules with PostgreSQL migrations. It does **not** contain an S3 signer, media-upload module, report-evidence service or object-storage adapter.
2. No private bucket, storage credentials, ClamAV service or media scanning worker is configured or implemented in current main.
3. The current backend does contain an in-app friendship graph and server-side friend-request/privacy rules. Stories-specific feed/media authorization, viewer privacy and revocation checks are not implemented yet. Contact-book synchronization is not implemented and must not be inferred or silently added.
4. No malware scanning/signature-validation pipeline is present in current main. Image-only publication must remain blocked until the scanner and private object-storage path are implemented and tested.
5. The current mobile Stories surface is a navigation placeholder; no story API or service is active.

This file is a target design, not evidence that any Stories/media/report-evidence service is implemented or deployed.

## Proposed data model (additive migration)

### stories
- id UUID primary key
- owner_user_id UUID references users
- status: upload_pending | pending_scan | scanning | published | rejected | expired
- object_key unique; object_version_id required before published
- media_type (image/jpeg, image/png, image/webp initially; video/mp4 only after a dedicated video scanning/transcoding pipeline is verified)
- size_bytes bounded by server policy
- created_at, published_at, expires_at, deleted_at
- CHECK expires_at = published_at + 24 hours for published records (enforced in service/trigger)

### story_views
- story_id, viewer_user_id, viewed_at
- unique(story_id, viewer_user_id) for one unique viewer per story
- no view record until the server has authorized the viewer and the media response is actually issued
- viewer list is visible only to the story owner; viewers cannot enumerate other viewers

### story_upload_intents
- owner_user_id, story_id, expected content type/size, expiry, consumed_at
- short-lived intent, single use, bound to the authenticated owner and exact object key/version

### story_cleanup_queue (or reusable expiry worker)
- exact object key + exact version ID
- retry count, next retry, last error, deleted_at
- database row is marked expired/deleted only after exact-version object deletion is confirmed

## API contract

All routes below are proposed and not present in current backend main. When implemented, all routes must require AccessTokenGuard and DTO validation.

- GET /stories/feed
  - Returns only published, unexpired stories for which the caller has a current mutual relationship with the owner.
  - Grouped by owner, with safe metadata only: story id, owner display fields, publishedAt, expiresAt, media type, viewedByMe.
  - No storage key, object version, signed URL, or viewer list in feed response.
- POST /stories/upload-intents
  - Creates owner-bound, single-use upload intent and short-lived presigned PUT URL.
  - Allowlisted MIME type, bounded size, signed Content-Type and Content-Length.
  - Private bucket with versioning enabled; fail closed if version ID is missing.
- POST /stories/:id/complete
  - Owner-only; HEAD verifies exact object version, size and MIME; status becomes pending_scan.
  - Idempotent completion; reject replay or a mismatched object.
- GET /stories/:id/media
  - Re-checks story state, expiry, and current mutual relationship on every request.
  - Returns a very short-lived signed URL for the exact clean object version, or a controlled streaming response.
  - Private/no-store response; no public CDN URL.
- GET /stories/:id/viewers
  - Owner-only; returns unique authorized viewers, with privacy policy applied.
- DELETE /stories/:id
  - Owner-only soft-delete followed by version-aware asynchronous physical deletion.

## Security and privacy controls

- Server-side authorization on every feed, metadata, media, and viewer request; never rely on the client to hide unauthorized stories.
- Re-check relationship at read time, not only at publication time. If either side removes/revokes the mutual relationship, future reads are denied.
- Random, unguessable object keys; bucket private; encryption at rest; TLS in production; object versioning mandatory.
- Upload intent TTL <= 5 minutes, single use, rate-limited per account/device/IP.
- Reject unsupported MIME, oversized files, malformed signatures, polyglots, and mismatched HEAD metadata.
- Quarantine until malware scan passes. Video requires separate parser, AV scan, metadata stripping/transcode and resource limits; no video publication before that pipeline exists.
- Signed media URL <= 60 seconds; exact version pinning; Cache-Control private, no-store; avoid third-party referrers.
- Record audit events for publication, deletion, moderation takedown, and access denials without logging signed URLs or secrets.
- Abuse report/takedown workflow must integrate with existing moderation decisions. A report alone does not auto-delete or punish.
- No background location or contact-book upload is needed for Stories.
- Do not expose online status, phone number, or hidden profile fields in story metadata.

## Expiry and retention

- TTL starts at published_at, using database/server time.
- Feed and media authorization exclude expires_at <= now() immediately, even if cleanup is delayed.
- Worker deletes the exact object version and then marks the row expired. Retry failures with bounded backoff and alerting.
- Story metadata/view records may be purged after object deletion according to a separately approved privacy-retention policy; do not invent that duration.
- This policy is independent from the 24-hour group-content rule. A report-evidence retention/legal-hold implementation and duration are not present in current main and must be decided separately.

## Delivery sequence

1. Reuse the existing mutual-friend relationship API and privacy tests; add a Stories-specific server-authoritative authorization query and revocation tests.
2. Add additive Stories schema and migration idempotency tests.
3. Implement upload intents, exact-version verification, quarantine scanning and image-only publication.
4. Implement feed/media/viewer/delete endpoints with authorization and expiry integration tests.
5. Connect Android repository to real API behind a disabled-by-default feature flag; preserve the honest placeholder until staging tests pass.
6. Add video only after a separate video scanning/transcoding design and infrastructure test.
7. Run load, access-control, revocation, replay, race, cleanup-retry and real-device tests before enabling the feature.

## Release gates

- No public object access; no missing-version fallback.
- Mutual relationship authorization tests pass for feed, media, viewers and revocation.
- Expired stories cannot be read even when cleanup worker is stopped.
- Upload replay, object substitution, wrong MIME/size, scanner outage and storage outage all fail closed.
- No Production deployment or live database migration without explicit owner approval.
