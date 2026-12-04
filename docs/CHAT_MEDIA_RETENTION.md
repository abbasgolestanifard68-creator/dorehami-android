# Chat media retention policy

## Approved product rule
- Direct/private conversation: retain an attachment until the first successful view by the recipient; expire it 24 hours after that first view.
- Group conversation: expire an attachment 6 hours after the message is sent. Opening or not opening the file does not change this deadline.
- The policy applies to image, video, audio, and general file attachments.
- The sender's own preview/download must not start the direct-message timer.
- Repeated views must never extend either deadline.

## Server-side enforcement
- All timestamps use PostgreSQL/server time. Client clocks and client-supplied expiry values are never trusted.
- Only a clean, attached file may be viewed. A successful recipient access calls the database function mark_chat_attachment_viewed atomically; the first timestamp wins.
- Every metadata lookup and signed-download request must reject expired_at IS NOT NULL or expires_at <= now().
- Group expiry is derived from the associated message's created_at, not upload-intent creation or first view.
- Direct expiry remains unset until the first recipient view. A sender view is rejected for timer purposes.
- Signed object URLs must be short-lived and must not outlive the attachment's remaining retention window. The download handler must re-check expiry before issuing a URL.

## Deletion and backup safety
- At expiry, revoke access immediately at the API layer.
- `ChatAttachmentExpiryWorker` claims due rows with `FOR UPDATE SKIP LOCKED`, deletes the exact pinned object version through a SigV4-signed S3 DELETE request, and only then marks the metadata row expired. Failures are retried with exponential backoff (capped at six hours); missing version IDs fail closed.
- Do not claim physical erasure merely because a database row was marked expired.
- Object-store versioning, lifecycle rules, replicas, backups, and CDN caches must be included in the deletion design. Backups must not silently restore expired media to user-visible access.
- No arbitrary retention duration is assigned to legal/audit evidence. This chat-media rule is separate from report evidence and its legal-hold policy.

## Current implementation boundary
Migration 015_chat_media_retention.sql adds attachment metadata and database-enforced expiry primitives. The current messaging API is text-only; no media upload/download endpoint or object-storage worker is activated by this migration. Those require a private object-storage configuration, malware scanning, version-aware deletion, and integration tests. No production database has been migrated and no production deployment is authorized.
