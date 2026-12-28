# Private Media Storage Architecture

Status: implementation specification; no bucket, credentials, or cloud resources have been created.

## Decision

Use an S3-compatible object-storage service for user-uploaded media. Buckets remain private. The API is the authorization boundary; clients never receive bucket credentials and never construct object keys. The first production implementation must be provider-neutral and must not assume that every S3-compatible service supports every AWS extension.

## Security invariants

- Block public access at the bucket/account level where the provider exposes that control. Do not enable public-read ACLs or public bucket policies.
- Keep access keys only in the backend runtime secret store. Never embed them in Android/iOS builds, source control, logs, analytics, or handoff documents.
- Use a dedicated least-privilege service identity scoped to the application bucket and required operations only.
- Generate opaque, server-owned object keys; never use a user-supplied filename as a key or path.
- Authorize every upload-intent and download-intent against the authenticated user, media record, conversation/group/story membership, block state, and current visibility policy.
- Presigned URLs are short-lived bearer credentials. Use the shortest practical expiry (initial target: 5 minutes), issue them only after authorization, avoid logging full URLs, and do not persist them.
- Do not expose a generic sign-arbitrary-key endpoint. The API accepts a media record ID, not an object key.
- Do not trust client MIME type, filename, or declared size. Enforce server-side allowlists, byte limits, signature/content sniffing, and image/video decoding checks before media becomes visible.
- Keep media quarantined until validation succeeds. Reject executable/script content and unsupported formats.
- Never put private media behind a public CDN origin. Any future CDN must preserve private authorization and be separately reviewed.
- Apply encryption at rest when supported by the provider; use TLS for all object-storage requests.

## Upload lifecycle

1. Client asks the API for an upload intent with media purpose, declared content type, and expected size.
2. API authenticates the session and checks purpose-specific authorization and quotas. It creates a pending media row and a random, non-guessable object key under a server-selected namespace.
3. API returns a narrowly scoped, short-lived presigned PUT (or multipart upload plan only when explicitly supported) with required content-type and checksum headers.
4. Client uploads directly to the private bucket. The client cannot choose a different key or widen permissions.
5. Client calls the API to complete the upload using the media ID. API verifies object existence, actual size, checksum where supported, and content type/signature; it then queues validation/transcoding if needed.
6. Only after validation succeeds does the record become ready and become referenceable by stories, chat, profile, or group features. Failed uploads remain inaccessible and are cleaned up.

For larger videos, use multipart upload with server-controlled part count/size, expiry, abort handling, and completion verification. Do not enable multipart until limits and cleanup are implemented and tested.

## Download lifecycle

1. Client requests access using a media record ID.
2. API verifies record state is ready and applies the relevant policy: owner, mutual-friend/story visibility, conversation participant, group membership, block rules, and expiration.
3. API returns a short-lived presigned GET URL. The URL must not be written to application logs or durable analytics.
4. Story media expires according to the story lifecycle (24 hours) and is deleted or made inaccessible by a scheduled cleanup process. Deletion must be idempotent and retryable.

## Suggested data model

The media table should hold: opaque UUID id, owner_user_id, purpose, unique server-generated object_key, status (pending, validating, ready, rejected, deleting, deleted), content_type_detected, size_bytes, checksum, created_at, expires_at, validated_at, and deleted_at.

Add indexes for owner/status, expiry/status, and object key uniqueness. References from messages, stories, profiles, and groups should point to media.id, never directly to an object key or URL. Preserve audit events for authorization-sensitive actions without recording signed URLs.

## Configuration inventory (names only; values belong in provider secret UI)

- S3_ENDPOINT: provider HTTPS endpoint.
- S3_REGION: provider region/compatibility value.
- S3_BUCKET: private application bucket name.
- S3_ACCESS_KEY_ID: dedicated service identity key.
- S3_SECRET_ACCESS_KEY: secret for that identity.
- S3_FORCE_PATH_STYLE: provider compatibility setting; default only after provider verification.
- S3_PRESIGN_TTL_SECONDS: initial target 300; enforce a strict server-side maximum.
- S3_UPLOAD_MAX_BYTES_IMAGE and S3_UPLOAD_MAX_BYTES_VIDEO: explicit product limits to be finalized before implementation.
- Optional server-side encryption configuration only after confirming provider support.

Do not put real values in .env.example, PR descriptions, CI logs, Dropbox, or test fixtures. .env.example may contain empty placeholders only.

## Operational controls

- Configure a lifecycle rule to abort incomplete multipart uploads after a short retention window.
- Add scheduled, idempotent cleanup for expired/rejected/pending objects and orphaned rows; retain audit metadata according to the privacy/retention policy.
- Monitor upload failures, validation rejection rates, storage growth, egress, presign errors, cleanup lag, and unusual per-user volume.
- Set provider-side budget/usage alerts where available. Object-storage costs include capacity, requests, and outbound traffic.
- Backups/versioning are not substitutes for deletion policy. Confirm provider versioning and lifecycle interaction before enabling either.
- Keep Postgres as the source of truth for media ownership and authorization. Redis may cache short-lived state only.

## Required tests before enabling uploads

- Unauthorized user cannot create upload intent or download URL.
- User cannot access another user's profile media, private conversation media, or non-visible story media.
- Block/unfriend/group-removal changes are enforced on the next URL issuance.
- Expired, pending, rejected, deleting, and deleted media never receives a download URL.
- Client cannot substitute key, content type, checksum, or object size to bypass server policy.
- Expired presigned URLs fail; URLs are not leaked in logs.
- Upload completion is idempotent; missing object, oversized object, invalid signature, and checksum mismatch are rejected.
- Cleanup safely retries after partial failure and does not delete media still referenced by a live entity.
- Provider compatibility tests cover TLS, path-style addressing, presigned PUT/GET, metadata/HEAD, and delete.

## Rollout gates

1. Select an S3-compatible provider only after verifying its endpoint, TLS, private bucket controls, presigned URL behavior, quotas, lifecycle, retention, and data-location requirements.
2. Implement the adapter and database migration in a separate code PR with tests; do not activate uploads by default.
3. Run staging tests using synthetic media only; verify private access from an unauthenticated browser fails.
4. Add monitoring, cleanup, and operational runbook before feature flag activation.
5. Enable by feature flag for a limited internal test, then expand only after security review.

## Current boundary

This document is a design/acceptance specification, not a claim that media upload/download is implemented. No provider, bucket, domain, credentials, or paid storage has been selected or provisioned. Existing local/Compose development must continue to work when S3 variables are absent; production must fail closed if media storage is required but not configured.