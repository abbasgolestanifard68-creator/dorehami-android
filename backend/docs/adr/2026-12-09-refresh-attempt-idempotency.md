# ADR: Idempotent refresh attempts after ambiguous network outcomes

- Status: Proposed; implementation intentionally blocked pending a production-grade key-management decision
- Date: 2026-12-09
- Scope: Backend refresh-token rotation and the iOS refresh client
- Baseline: `main` at `862750be2fb570c4d67bc4d4121b311ab7c9d527`

## Context

The current `POST /v1/auth/session/refresh` contract accepts only `refreshToken`. Its DTO uses a strict validation pipe with `whitelist` and `forbidNonWhitelisted`, so an additional request identifier is currently rejected. `SessionService.refresh()` stores only SHA-256 token digests and rotates a token in a database transaction. When a presented token already has `replaced_by`, the service revokes the entire token family and session as refresh-token reuse.

That policy detects genuine replay, but it cannot distinguish a malicious replay from a retry of the exact same logical refresh attempt after the server committed rotation and the response was lost. The current response contains newly generated access and refresh tokens, neither of which can be reconstructed from the stored SHA-256 digests.

The repository currently has no identified response-encryption/KMS abstraction, no configured encryption key, and no idempotency record. Persisting the new plaintext tokens or returning a replacement token derived from an improvised secret is not acceptable.

## Decision

Adopt a client-generated `refreshAttemptId` (UUID) as the identity of one logical rotation attempt. The client must reuse the same UUID only when retrying that exact attempt with the same previous refresh token. After receiving a definitive successful response, the next rotation must use a new UUID.

The server may replay a previously committed response only when all of the following match:
1. The attempt UUID is valid and is associated with the same session/family.
2. The SHA-256 digest of the presented previous refresh token matches the digest bound to that attempt.
3. The attempt completed successfully and remains inside a short, explicit replay window.
4. The stored response passes authenticated decryption and all integrity/binding checks.

A different attempt UUID presented with an already-consumed refresh token remains a reuse event and continues to revoke the family. A mismatched token, session, or attempt binding must never receive the cached credentials.

## Required secure response storage

Before implementation, provide a reviewed `RefreshResponseProtector` abstraction backed by an approved managed KMS/envelope-encryption service. Preferred envelope flow:

1. Obtain a fresh data-encryption key from the managed KMS before acquiring database row locks.
2. Use the plaintext data key only in process memory to encrypt the complete successful response with an AEAD construction such as AES-256-GCM, using a unique nonce.
3. Persist only ciphertext, nonce, authentication tag, wrapped data key, key-version identifier, and non-secret binding metadata.
4. Bind the ciphertext with associated authenticated data containing the attempt UUID, session ID, family ID, and presented-token digest.
5. Discard the plaintext data key as soon as possible; never log credentials, plaintext data keys, or decrypted response bodies.
6. On a legitimate retry, unwrap through the managed KMS and authenticate/decrypt only after all request bindings and expiry checks pass.

KMS unavailability must fail closed without rotating a token or returning a partially committed success. Do not introduce a static hard-coded key, reuse a global key without a rotation plan, store plaintext access/refresh tokens, or silently downgrade to an unprotected cache. KMS calls must not be made while holding user/session database row locks.

## Transaction and concurrency requirements

- Keep the established lock order: user, then refresh token/session; document and test the exact order for the new idempotency row.
- The idempotency record, refresh-token rotation, session token-hash update, and encrypted response must commit atomically.
- A unique constraint must prevent two different payloads from claiming the same attempt within its scope.
- Concurrent duplicate requests with the same attempt ID and same old-token digest must converge on one committed response.
- Same attempt ID with a different old-token digest is a conflict and must not disclose the stored response.
- Different attempt IDs racing on one old token must preserve replay detection and family revocation policy.
- A crash before commit must leave no usable rotated token or replay record. A crash after commit must permit the same attempt to recover its exact committed response.
- Logout/revocation must invalidate outstanding replay eligibility; an idempotent retry must never resurrect a revoked session.

## Proposed persistence shape (not yet a migration)

A dedicated table such as `refresh_attempt_responses` should contain:
- `id` (UUID primary key)
- `session_id`, `family_id`
- `attempt_id` (UUID)
- `presented_token_hash` (SHA-256 digest)
- `response_ciphertext`, `response_nonce`, `response_tag`
- `wrapped_data_key`, `kms_key_version`
- `created_at`, `expires_at`, `completed_at`

Add a uniqueness constraint on `(session_id, attempt_id)`, plus indexes supporting expiry cleanup and token-digest lookup as needed. Store no plaintext token, no unwrapped data key, and no bearer credential in logs or audit metadata. Exact columns, foreign keys, retention, and cleanup policy require review against the deployed PostgreSQL version and KMS provider before a migration is authored.

## API and client contract changes

- Use the existing `Idempotency-Key` HTTP request header for a strictly validated UUID attempt identifier. `main` already includes this header in the CORS allowlist, so keep the JSON body (`RefreshSessionDto`) unchanged and continue strict rejection of unknown body fields. The controller must explicitly validate the header and reject missing, malformed, or oversized values.
- Include the attempt ID in the request and bind it to the old refresh token digest on the server.
- Keep the successful response shape stable unless a separately versioned contract requires otherwise.
- Update iOS so a single logical attempt retains its UUID across transport retries and process recovery, while a new rotation gets a new UUID.
- Do not automatically retry an ambiguous refresh on the current client until the server implementation and contract tests are deployed to a non-production staging environment.
- Define a bounded replay window and client retry policy together; do not treat the replay window as an extension of refresh-token lifetime.

## Security and test acceptance matrix

1. First valid attempt rotates exactly once and returns a usable token pair.
2. Same attempt ID + same old token after a simulated lost response returns the exact same committed response inside the replay window.
3. Same attempt ID + different old token is rejected without returning cached credentials.
4. Different attempt ID + consumed old token is detected as reuse and revokes the family.
5. Concurrent duplicate requests with identical attempt ID converge to one result.
6. Concurrent requests with distinct attempt IDs preserve the documented reuse policy.
7. Expired idempotency response cannot be replayed.
8. Logout/revocation before retry prevents response replay and session resurrection.
9. KMS unavailable before rotation leaves the old token usable and creates no partial rotation.
10. Crash/fault injection before commit and after commit has the atomic outcomes described above.
11. Ciphertext, tag, nonce, wrapped key, or associated-data tampering fails closed.
12. KMS key rotation and old-key decryption during the bounded replay retention period are tested.
13. No test, log, database column, fixture, or telemetry event exposes plaintext credentials.

## Rollout plan

1. Select and provision the managed KMS/key policy through an explicitly approved infrastructure workflow.
2. Implement the protector abstraction and database migration in a separate feature branch.
3. Add backend unit, PostgreSQL integration, concurrency, and fault-injection tests.
4. Deploy backend support to staging first; verify old clients remain compatible or explicitly version-gate the new required field.
5. Update iOS client to persist and reuse the attempt UUID securely for the bounded retry period.
6. Enable automatic retry only after staging verification and an explicit release decision.

## Current implementation status

This ADR is documentation only. No backend source, migration, API DTO, iOS contract, database, `main`, or Production environment has been changed. The implementation is blocked because the repository does not yet provide an approved KMS/envelope-encryption integration or a documented key-rotation/secret-management policy.
