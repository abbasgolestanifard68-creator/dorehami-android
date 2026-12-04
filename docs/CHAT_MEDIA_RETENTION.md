# Chat media retention policy

## Approved product rule
- Direct/private conversation: retain an attachment until the first successful view by the recipient; expire it 24 hours after that first view.
- Group conversation: expire an attachment 6 hours after the message is sent. Opening or not opening the file does not change this deadline.
- The policy applies to image, video, audio, and general file attachments.
- The sender's own preview/download must not start the direct-message timer.
- Repeated views must never extend either deadline.

## Server-side enforcement
- All timestamps use PostgreSQL/server time. Client clocks and client-supplied expiry values are never trusted.
- Only a clean, attached file may be viewed. The first-view timestamp must represent a server-confirmed successful content delivery to a recipient, not merely opening a screen, requesting metadata, issuing a presigned URL, or receiving a client-side acknowledgement. A client-side acknowledgement alone is untrusted. The implementation must either stream the object through the API and mark the view only after the response body has been delivered successfully, or use a storage-side event/receipt that the server can independently verify. The verified event then calls mark_chat_attachment_viewed atomically; the first timestamp wins.
- Every metadata lookup and signed-download request must reject expired_at IS NOT NULL or expires_at <= now().
- Group expiry is derived from the associated message's created_at, not upload-intent creation or first view.
- Direct expiry remains unset until the first recipient view. A sender view is rejected for timer purposes.
- Signed object URLs must be short-lived and must not outlive the attachment's remaining retention window. The download handler must re-check expiry before issuing a URL. A presigned URL by itself cannot establish that the recipient actually viewed or received the file; do not start the 24-hour timer at URL issuance.

## Deletion and backup safety
- At expiry, revoke access immediately at the API layer.
- `ChatAttachmentExpiryWorker` claims due rows with `FOR UPDATE SKIP LOCKED`, deletes the exact pinned object version through a SigV4-signed S3 DELETE request, and only then marks the metadata row expired. Failures are retried with exponential backoff (capped at six hours); missing version IDs fail closed.
- Do not claim physical erasure merely because a database row was marked expired.
- Object-store versioning, lifecycle rules, replicas, backups, and CDN caches must be included in the deletion design. Backups must not silently restore expired media to user-visible access.
- No arbitrary retention duration is assigned to legal/audit evidence. This chat-media rule is separate from report evidence and its legal-hold policy.

## Current implementation boundary
Migration 015_chat_media_retention.sql adds attachment metadata and database-enforced expiry primitives; migration 016 adds retryable version-aware deletion. The expiry worker and storage deletion signer are implemented and covered by unit tests, but no media upload/download endpoint or end-to-end media delivery flow exists yet. The current messaging API is text-only. Before activating media, implement verified successful-delivery semantics for the private-chat first-view timer, authenticated download authorization, malware scanning, private object-storage configuration, and provider integration tests. No production database has been migrated and no production deployment is authorized.

## Required media API contract (not yet implemented)
1. `POST /conversations/:id/attachments`: authenticate the user, verify conversation membership, enforce per-user/per-conversation rate and quota limits, validate an allowlisted media type and bounded size, create a random server-owned object key, and persist an upload-pending attachment intent. Never accept a client-supplied storage key, object version, scan state, expiry, or sender ID.
2. Upload directly to a private quarantine bucket using a short-lived signed PUT URL with signed content type and exact content length. The URL must be scoped to one random object key and must not grant reads or list access.
3. `POST /conversations/:id/attachments/:attachmentId/complete`: lock and re-check the pending intent, verify object size/type and obtain the exact immutable object version from storage, then enqueue scanning. Completion must be idempotent and must reject expired/replayed intents.
4. A scanner worker reads the pinned version, validates file signatures and scans it. Only a clean result can transition the attachment to `clean`; infected, malformed, missing, or unscannable files remain unavailable and are scheduled for quarantine deletion. Never trust a client MIME type as proof of file content.
5. `GET /conversations/:id/attachments/:attachmentId/content`: re-check authenticated membership, attachment-to-message binding, clean scan status, expiry, and group membership at request time. The sender must not trigger the direct-message first-view clock. For direct conversations, start the 24-hour timer only after a server-verifiable successful content delivery; do not start it on metadata access or URL issuance. A streaming proxy can record completion after the response stream finishes; if a signed storage URL is used instead, an independently verifiable storage delivery event/receipt is required.
6. Group attachment expiry is fixed from the persisted message `created_at` + six hours and must never be extended by views, retries, or message edits. Direct expiry is first verified recipient delivery + 24 hours and must be write-once.
7. All reads must fail closed when storage, scanner, database, or version metadata is unavailable. Use private no-store response headers; do not expose object keys, permanent URLs, or storage credentials.

## Worker recovery and idempotency requirements
- The deletion worker has a crash window after the provider deletes an object version but before the database marks the row expired. Before declaring deletion failed on a provider 404, the adapter must independently verify that the exact pinned version is absent; a generic 404 must not be blindly treated as proof of erasure.
- A stale `deletion_started_at` claim may be recovered only after re-checking the exact version state. The provider adapter must distinguish confirmed absence, successful deletion, transient failure, and authorization/configuration failure.
- Keep API access revoked as soon as `expires_at <= now()`, even while physical deletion retries are pending. The database row's `expired_at` is a physical-deletion confirmation, not the access-control gate.
- The current chat attachment schema allows up to 50 MiB, while the existing ClamAV scanner service used by report evidence has a 10 MiB limit and is not yet wired to chat attachments. Do not activate chat uploads until a dedicated chat scan path and a consistent size policy are implemented and tested.
