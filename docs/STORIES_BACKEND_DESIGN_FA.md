# Stories — Backend Design and Delivery Plan

## Product contract

- Stories are shown in the horizontal rail directly below the three home tabs and above the content list.
- The rail is present on the Private Chat, Groups, and Tickets tabs. Stories are not duplicated in the bottom navigation.
- A story expires 24 hours after the server records successful publication, not after first view.
- Only mutual in-app friends/approved reciprocal contacts may discover or view a story. A one-way follow/contact is not sufficient.
- No story, viewer, media URL, or existence signal may be returned to an unauthorized account.
- Story creation and viewing are separate from chat retention. The 24-hour story TTL must not change private-chat retention or group-message retention.
- The UI must show an honest empty/loading/error state. Never fabricate story cards, viewers, or counts.

## Existing dependencies and blockers

1. The repository has authenticated NestJS APIs and PostgreSQL migrations. The current backend source inspection did not locate a production-ready S3-compatible object-storage signer or Stories storage adapter.
2. Support evidence schema includes file scan metadata, but that is not proof of an operational malware scanner or private object-storage pipeline. No production bucket, credentials, or ClamAV service are provisioned.
3. The backend now has a server-authoritative FriendsModule and additive friendship/block schema (`017_friendships_privacy.sql`). The feed must use accepted edges and re-check either-direction blocks on every read; pending requests and one-way relationships never qualify.
4. Existing malware scanning/signature validation is scoped to report evidence (JPEG, PNG, WebP, PDF). It must not be assumed to safely scan video.
5. The current mobile Stories surface is a navigation placeholder; no story service is active.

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

All routes require a valid authenticated session and DTO validation. The current Stories feed uses the scoped StoriesAccessTokenGuard so account eligibility can be reported as 403 ACCOUNT_NOT_ELIGIBLE; other modules retain AccessTokenGuard.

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
- This policy is independent from 24-hour group content retention and report evidence legal-hold retention.

## Delivery sequence

1. Build/verify the mutual-friend relationship API and privacy tests.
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


## Implementation checkpoint — 2026-12-28

A draft implementation slice is under review in PR #162. It adds migration `028_stories_core.sql`, an authenticated `GET /v1/stories/feed`, safe metadata grouping, HMAC-signed opaque cursor pagination, and SQL predicates for active/age-eligible participants, accepted mutual friendship, expiry, and either-direction blocks. The schema is image-only and records upload-intent, unique-view, and exact-version cleanup state.

This is not a launch-ready Stories implementation. No upload-intent HTTP flow, S3-compatible provider adapter, private bucket/versioning verification, quarantine scanner, media authorization URL issuance, owner-only viewer endpoint, deletion worker, or staging end-to-end tests are included in this slice. The feed route returns metadata only and cannot publish stories. Android remains unconnected and must remain a placeholder until the remaining server/storage/security gates pass.

Correction to the earlier dependency note: the current main branch contains a FriendsModule and friendship/block migrations; the remaining work is to reuse those live relationship records correctly in every Stories access path, not to invent a separate friend graph. Repository inspection did not locate a production-ready Stories storage/signing implementation; no bucket or scanner is provisioned.


### Feed behavior implemented in draft PR #162

The current draft API accepts `GET /v1/stories/feed?limit=20&cursor=<opaque>`. The limit is validated from 1 to 100 owner groups. Pagination is owner-group based and never splits one owner's active stories between pages. The signed cursor binds the authenticated viewer, feed snapshot, unread state, latest publication timestamp, and owner UUID. Groups are ordered unread-first, then newest latest-story timestamp, then owner UUID; stories inside a group are ordered by publication time ascending and story UUID. New stories published after the first page snapshot do not shift later pages. View records are also evaluated only when viewed_at <= snapshotAt, so views created between pages do not reorder the same cursor snapshot. Expired stories remain excluded using current server time.

The feed SQL re-checks active and age-eligible viewer/owner accounts, accepted friendship, either-direction blocks, publication status, and server-time expiry on every request. The response contains no object key, version identifier, signed media URL, or viewer identity. The database migration and this feed slice remain in an unmerged draft PR pending CI and review.


### Security review closure — cursor binding and eligibility response

The feed cursor payload now includes the authenticated `viewerId`; HMAC verification also checks exact viewer equality, so a valid cursor copied from account A is rejected for account B before any feed query. A regression test covers cross-viewer replay.

The Stories route uses a scoped session guard that validates the access-token/session without globally changing other endpoints. `StoriesService` then locks and checks the viewer row (`status='active'` and `age_verified_at IS NOT NULL`) inside the feed transaction and returns `403 ACCOUNT_NOT_ELIGIBLE` when the account is not eligible. The SQL feed query repeats eligibility predicates as defense in depth. An integration test covers a suspended viewer. Other endpoints retain the existing `AccessTokenGuard` behavior.


### Pagination consistency correction

The first-page snapshot now freezes both story publication and unread-state evaluation. The `story_views` join only considers `viewed_at <= snapshotAt`; a view created between page requests therefore cannot move an already-paged owner from the unread partition to the read partition and duplicate/skip that owner on the next page. Expiry remains evaluated against current server time on every page, so expired stories are still excluded immediately. A PostgreSQL integration regression test inserts a view after page one and verifies that the already-paged owner is not repeated while the next owner remains reachable.
