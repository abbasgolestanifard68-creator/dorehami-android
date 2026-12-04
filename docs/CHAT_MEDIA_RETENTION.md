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
