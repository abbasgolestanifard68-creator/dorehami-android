# Stories private media lifecycle — implementation contract

Status: implementation contract and gated delivery plan. This document does not enable Stories, provision infrastructure, or claim a live storage/scanner integration.

## Scope and invariants

1. Upload: authenticated active 18+ owner; image/jpeg, image/png, image/webp only; maximum 10 MiB; server-generated UUID object key; upload grant TTL <= 300 seconds; private quarantine only; bucket versioning mandatory.
2. Scan: the exact immutable object version is fetched server-side and scanned. Magic bytes and decoded image format must match the declared media type. Decoder enforces dimension/pixel limits. clean is the only publishable verdict. infected -> rejected; timeout, unavailable, malformed response or unknown verdict -> fail closed and remain unpublished.
3. Media access: every request re-checks viewer and owner active/18+, story published/unexpired, accepted friendship and no block in either direction. The client never supplies object key/version. Signed GET TTL <= 60 seconds; do not log URL. Record a view only after authorization.
4. Expiry: expires_at is exactly published_at + 24 hours. Claim work with FOR UPDATE SKIP LOCKED. Delete the exact version, never key-only. Retry idempotently with bounded exponential backoff and alerting.
5. Android: keep Stories upload/feed controls disabled until backend, private storage, scanner, worker, staging E2E and security gates pass. Consume only the documented API contract; never store object keys or long-lived signed URLs.

## Proposed API contract

- POST /v1/stories/uploads — body {mediaType, sizeBytes, checksumSha256?}; returns {storyId, uploadIntentId, uploadUrl, uploadMethod:"PUT", uploadHeaders, uploadExpiresAt}. The upload URL is short-lived and must not be logged or persisted.
- POST /v1/stories/uploads/:intentId/complete — no client object key/version; server HEADs the server-generated key, pins the provider's exact version ID, validates size/checksum/type, reads that exact version, scans it, then atomically consumes the intent and publishes.
- GET /v1/stories/:storyId/media — reauthorizes and returns {mediaUrl, expiresAt}; records a view after authorization.
- DELETE /v1/stories/:storyId — owner-only; marks deleted and enqueues exact-version cleanup.
- GET /v1/stories/:storyId/viewers — owner-only; paginated identities, never exposed in public feed.
- GET /v1/stories/feed — existing cursor-based feed; no object key, version ID, scanner result, signed URL or viewer identity in payload.

## Trusted storage adapter contract

The application requires a server-side adapter implementing:
- createUploadGrant({objectKey, contentType, contentLength, expiresInSeconds, ifNoneMatch:"*"}) — must tag the uploaded version `state=quarantine`.
- headExactObject({objectKey}) -> {versionId, contentLength, contentType, checksumSha256}
- readExactObject({objectKey, versionId}) -> byte stream
- createReadGrant({objectKey, versionId, expiresInSeconds})
- markVersionPublished({objectKey, versionId}) and markVersionQuarantine({objectKey, versionId}) — change tags on the exact immutable version only after scan outcome and publication transaction handling.\n- deleteExactVersion({objectKey, versionId})

The implementation must use an official, pinned S3-compatible SDK/presigner; no handwritten SigV4. The provider must prove private-by-default access, object versioning, exact-version HEAD/GET/DELETE/tagging, checksum behavior, content-length enforcement, short-lived method-scoped presigning and conditional create (`If-None-Match: *`) so a reusable presigned PUT cannot silently create multiple versions at one key. Configure a lifecycle rule that expires `state=quarantine` objects after a short safety window and removes their noncurrent versions; clean publication changes only the exact scanned version tag to `state=published`. Any unsupported conditional-write, version-tagging or lifecycle behavior is a provider blocker. No provider has yet been provisioned or approved.

## Scanner contract

A trusted scanner adapter accepts the exact object bytes/version and returns a strict schema:
{ verdict: "clean" | "infected", detectedMediaType, width, height, sha256 }.
The scanner must decode images safely, validate magic bytes, enforce pixel/dimension caps and reject malformed/polyglot/decompression-bomb files. Only verdict=clean with matching MIME/hash and valid dimensions may publish. Every timeout, transport failure, invalid JSON, missing field or unknown verdict is unavailable, never clean. No scanner is currently provisioned.

## Worker contract

- Claim due published stories and due cleanup rows in bounded batches using row locks and SKIP LOCKED.
- Atomically transition expired stories and insert one cleanup row containing story_id + object_key + exact object_version_id.
- Delete the exact version; mark queue completion only after provider confirms deletion.
- On failure, increment retry_count and schedule bounded exponential backoff with jitter; persist a non-sensitive error code and emit an alert.
- Expired unconsumed intents are consumed by the worker; pending-scan intents with a pinned version are queued for exact-version deletion. Uploads never completed by the client have no pinned version and are removed by the required `state=quarantine` lifecycle rule. The application pins a version ID as soon as completion inspects it. Do not delete by key without a version ID.
- Worker is invoked by a managed scheduler/cron in deployment; no scheduler or production job is configured yet.

## Required automated tests

- Intent ownership, expiry, replay, MIME/size validation and rate limits.
- Provider contract tests for private ACL, versioning, exact version operations, checksum, presign method and TTL.
- Scanner clean/infected/timeout/unavailable/malformed response; all non-clean states fail closed.
- Authorization matrix: stranger, pending/removed friend, blocks in both directions, inactive/under-18 viewer and owner, expired/deleted story.
- Concurrency: duplicate completion, competing publish, multiple workers, deletion retry, intent replay.
- Privacy assertions: no object key/version/signed URL/viewer list in feed or logs.
- Android contract tests for empty/loading/content/error/retry, pagination, expired URL refresh and upload-completion idempotency.

## External gates that cannot be fabricated

The repository has no production-ready S3 SDK/adapter, private bucket, scanner, worker scheduler, or staging credentials. Selecting/provisioning a provider, issuing credentials, configuring a staging endpoint and accepting any non-zero cost are owner-controlled. Until those are supplied, the app must fail closed and Stories must remain disabled. The implementation can be tested against fakes and local free services, but that is not evidence of production storage/scanner readiness.

## Release sequence

A. Implement backend media endpoints and adapter ports with deterministic fake-based tests.
B. Integrate a real private S3-compatible provider using its official SDK and lockfile; prove contract tests in staging.
C. Integrate a real malware scanner and safe image decoder; prove fail-closed tests in staging.
D. Enable expiry worker on staging; run retry, duplicate-worker and restore/cleanup drills.
E. Wire Android Stories UI to the API while feature flag remains off; run Android CI and device tests.
F. Independent security review and owner approval; only then may merge, staging activation and production rollout be considered.


## Implementation status — 28 December 2026

- Backend PR #166 now contains authenticated upload-intent creation/completion, authorized media URL issuance, owner deletion, owner-only viewer listing, official S3-compatible storage adapter, ClamAV + Sharp scanner adapter, fail-closed defaults, a cleanup worker and a CLI entrypoint.
- A PostgreSQL integration test exercises the lifecycle using fake storage/scanner adapters. This validates application/database orchestration only; it does not prove a real provider or antivirus engine.
- Android PR #167 contains a Compose screen, gallery image selection, bounded 10 MiB read, direct bearer-free PUT to a presigned URL, completion, feed cursor pagination, previous/next story viewing and short-lived media URL display. Its Stories feature flag is intentionally false.
- The storage and scanner implementations are deliberately unconfigured by default. This is a safe gate, not a production-ready media provider. The worker CLI must not be scheduled until exact-version storage deletion is configured and tested.
- Outstanding external work: provision a private versioned S3-compatible service and a real ClamAV scanner in an owner-approved free staging environment; supply credentials through the secret manager; run provider/scanner contract tests; configure the worker schedule; complete staging E2E and security review. Only then change the Android flag and consider merge/deployment with separate owner approval.
