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


## Security addendum: threat model, protector contract, and operational protocol

### Threat model and trust boundaries

The protected asset is the exact successful refresh response, including the newly issued access and refresh credentials. The database is treated as potentially readable by an attacker; database confidentiality alone is not a security boundary. The application process, its authenticated KMS identity, and the managed KMS are separate trust boundaries. A compromised application process can observe plaintext while handling a request and is therefore outside the protection provided by envelope encryption; process hardening, least-privilege IAM, secret-free diagnostics, and incident response remain required.

The implementation and review must explicitly address:

- **Stolen or malicious replay:** a consumed refresh token with a different attempt ID remains a reuse event. Possession of an attempt ID alone is insufficient to retrieve a response.
- **Attempt-ID substitution:** the same attempt ID with a different old-token digest, session, or family is a conflict; never return the cached response and never disclose whether another binding exists.
- **Ciphertext or metadata tampering:** altered ciphertext, nonce, tag, wrapped key, key version, expiry, or binding metadata must fail closed. Authenticated associated data must bind all security-relevant identity fields.
- **Database read compromise:** an attacker reading the database must see only ciphertext, wrapped DEKs, token digests, and non-secret metadata. No plaintext credentials or unwrapped DEK may be persisted.
- **KMS outage, throttling, or timeout:** no unprotected fallback is permitted. A failed key operation must not produce a token rotation, a partial commit, or a success response.
- **Key rotation and retirement:** each record identifies the exact wrapping-key version needed to unwrap its DEK. Old versions remain decrypt-capable only for the bounded lifetime of records that reference them; retirement must account for replay expiry and cleanup completion.
- **Logout/revocation race:** a retry racing with logout or revocation must not resurrect a session or replay credentials after revocation commits.
- **Concurrent requests:** identical duplicate attempts converge on one committed result; distinct attempts competing for one old token preserve the existing reuse-detection policy.
- **Observability leakage:** request/response bodies, Authorization headers, refresh tokens, access tokens, plaintext DEKs, decrypted response payloads, and KMS plaintext outputs must be excluded from logs, traces, metrics labels, crash reports, and audit metadata.

Use generic client-facing errors for binding failures where distinguishing the reason would create an oracle. Internal audit events may record a stable reason code and record ID, but never credentials, raw attempt payloads, or cryptographic plaintext.

### Provider-neutral protector contract

Define a narrow application-owned interface; do not expose provider SDK types to the auth domain. Its conceptual responsibilities are:

- `createEncryptionContext()`: obtain a fresh data-encryption key (DEK) and return its short-lived plaintext bytes, wrapped representation, and immutable key-version identifier.
- `encrypt(plaintext, nonce, associatedData, plaintextDek)`: perform authenticated encryption using an approved AEAD implementation and return ciphertext plus authentication tag.
- `decrypt(ciphertext, nonce, tag, associatedData, wrappedDek, keyVersion)`: unwrap the DEK through the configured KMS and authenticate/decrypt the ciphertext.
- `destroyPlaintextKey(key)`: best-effort explicit zeroization where the runtime permits it; never claim guaranteed zeroization in a garbage-collected runtime.

The interface must not accept arbitrary caller-selected algorithms or key versions. Algorithm, nonce length, tag length, encoding, and maximum payload size are fixed by reviewed configuration. The preferred construction is AES-256-GCM with a fresh 256-bit DEK per successful attempt and a cryptographically random 96-bit nonce. A fresh DEK per record materially simplifies nonce uniqueness; still generate a fresh nonce with a CSPRNG and reject malformed lengths. Use a vetted cryptographic library, not custom cryptographic code.

Construct associated authenticated data from a canonical, versioned, unambiguous binary or length-prefixed encoding of: protocol version, session ID, family ID, attempt UUID, presented old-token SHA-256 digest, response format/version, and immutable record identity. Do not concatenate variable-length strings without framing. Store the AAD version so future formats can be migrated deliberately. Any mismatch must cause authentication failure.

The plaintext DEK exists only in process memory for the shortest possible interval. Persist only the wrapped DEK, ciphertext, nonce, tag, KMS key-version identifier, AAD format version, and non-secret binding metadata. Do not persist a plaintext response, plaintext DEK, or bearer credential in a queue, cache, temporary file, database column, or diagnostic event.

### Avoiding KMS calls under database locks

The initial-attempt flow must avoid KMS network calls while holding database row locks or an open transaction:

1. Compute the presented refresh-token digest and perform a non-locking preflight read to identify a plausible active session/token candidate. This read is an optimization only; it is not authoritative.
2. If no plausible candidate exists, follow the existing invalid/reuse handling without requesting a DEK.
3. For a plausible candidate, request a fresh DEK from KMS before beginning the transaction. If KMS is unavailable, fail closed before any rotation.
4. Begin the database transaction; acquire locks in the established global order (user, then token/session, then attempt record, with the final exact order verified against all existing auth paths).
5. Revalidate every preflight fact under lock: token digest, session/family ownership, active/revoked state, expiry, and attempt uniqueness. Never trust the preflight result after a race.
6. Generate the response credentials only after authoritative validation. Serialize the complete success response using a versioned deterministic response format; encrypt locally with AEAD while the transaction is open. No KMS network call occurs inside the transaction.
7. Persist the token rotation, session hash update, and encrypted replay record in the same transaction. Commit them atomically. Return the response only after commit succeeds.
8. Explicitly release references to plaintext DEK and plaintext serialized response as soon as practical.

A preflight race can cause an unnecessary DEK request; this is an acceptable bounded cost for avoiding KMS calls under locks. Add rate limits and KMS quotas/cost monitoring before rollout. If the KMS supports a documented local data-key cache, do not introduce one in this design without a separate security review; caching plaintext DEKs expands exposure and complicates rotation.

For a duplicate retry, first perform a non-locking lookup by the scoped attempt identity and compare the supplied token digest and session/family bindings. Check completion and expiry before any unwrap request. Then unwrap/decrypt outside database locks. Before returning plaintext, re-enter a short transaction, lock in the same global order, and revalidate that the session is still active, the attempt remains eligible, the bindings and expiry are unchanged, and no logout/revocation won the race. If the final revalidation fails, discard the decrypted response and return a generic rejection. This two-phase read/decrypt/revalidate flow avoids KMS calls under locks while preventing a stale pre-check from authorizing replay after revocation.

### Transaction and duplicate-request algorithm

The database uniqueness constraint on `(session_id, attempt_id)` is the final arbiter for duplicate claims. The application must not rely on an in-memory mutex, Redis lock, or process-local cache for correctness.

- Same attempt ID and same old-token digest: exactly one transaction wins the insert and rotation. A competing request waits/re-reads the committed record and may return the same response only after successful decryption and final eligibility revalidation.
- Same attempt ID and different old-token digest: return a generic conflict/rejection; never return the first request's response and never overwrite its binding.
- Different attempt IDs using the same consumed old token: preserve the existing refresh-token reuse response and family revocation semantics. The transaction that observes the consumed token must not be mistaken for a duplicate.
- If a concurrent insert hits the unique constraint, roll back that transaction, then perform the normal duplicate lookup/decrypt/revalidation path outside locks. Do not attempt to call KMS while recovering inside the failed transaction.
- Logout/revocation and replay must serialize through the same session/family lock discipline. The final replay authorization check must observe revocation committed before it; if replay commits its authorization first, document the exact linearization point and ensure logout immediately invalidates any subsequent attempt.
- Database deadlocks and serialization failures may be retried only with the same logical attempt ID and old token, under a bounded retry policy. Never mint a new attempt ID merely because the database transaction was retried.

### Persistence and retention refinements

The proposed `refresh_attempt_responses` record should additionally include `aad_version`, `response_format_version`, and a minimal state such as `completed` (or use a schema whose row is created only as part of the successful atomic commit). Define database constraints so incomplete records cannot be replayed. Use a foreign key to the owning session with deletion/revocation semantics reviewed explicitly.

Required constraints and indexes:

- Unique `(session_id, attempt_id)`.
- Index on `expires_at` for bounded batch cleanup.
- Index on `presented_token_hash` only if query plans demonstrate it is needed; avoid adding sensitive digest indexes without a concrete lookup requirement.
- Check constraints for valid state transitions and `expires_at > created_at`.
- Database permissions that prevent ordinary application/reporting roles from selecting unrelated encrypted-response rows; only the auth service's least-privilege role may access them.

Choose a short replay TTL based on measured mobile retry behavior and threat analysis; it must be materially shorter than refresh-token lifetime and must not extend that lifetime. The numeric TTL remains a deployment decision and must be identical across server enforcement, client persistence policy, monitoring, and cleanup. Cleanup is asynchronous and bounded; expiry enforcement occurs on every read regardless of cleanup status. A cleanup lag must never extend replay eligibility.

### Key rotation and KMS failure policy

Every wrapped DEK is stored with the immutable KMS key-version identifier used to wrap it. New records use the currently active key version. During rotation, old key versions remain enabled for decrypt/unwrap only until all records referencing them have expired and been deleted, plus a documented operational safety margin. Do not destroy or disable an old version merely because a new version is active. Rotation must be auditable and tested with records created both before and after the rotation boundary.

KMS timeouts, access-denied responses, throttling, malformed wrapped keys, unknown key versions, and authentication-tag failures all fail closed. Never fall back to plaintext storage, a hard-coded key, a local unreviewed master key, or a different provider without an approved migration. Distinguish transient infrastructure errors from permanent integrity failures in internal metrics, but do not reveal sensitive details to clients. Alert on elevated unwrap failures, unexpected key-version use, and cleanup backlog without putting identifiers or secrets in metric labels.

### HTTP replay fidelity

The encrypted payload must represent the exact application-level successful response needed by the client: status code, content type, response body bytes, and only explicitly allowlisted stable headers. Do not cache hop-by-hop headers, Date, connection metadata, request IDs, Set-Cookie, or headers that must be regenerated per transport attempt. The response serializer/version must be stored and authenticated as AAD. Replays must not silently reconstruct a semantically similar but byte-different token pair; they return the exact committed credential pair and stable response representation. If the API contract later changes, version the response format and retain compatible decrypt/deserialize support for the full replay TTL.

### Expanded verification matrix

In addition to the original acceptance matrix, require:

1. Preflight says active but the token is revoked before the transaction: no rotation and no replay row.
2. Preflight says active but the session expires before the transaction: no rotation.
3. KMS key generation fails, times out, or is throttled before locking: old token remains usable; no partial write.
4. KMS unwrap fails for a legitimate retry: no response disclosure and no session mutation.
5. Replay decrypt succeeds but logout commits before final revalidation: decrypted bytes are discarded and no credentials are returned.
6. Replay final revalidation wins before logout: document and verify the serialization/linearization behavior; logout then revokes the session.
7. Same attempt ID, same digest, concurrent across multiple backend processes: one rotation and byte-identical successful responses.
8. Same attempt ID, different digest, concurrent across processes: no cross-binding response disclosure.
9. Different attempt IDs, same old token, concurrent across processes: reuse policy is preserved deterministically.
10. Unique-constraint conflict recovery performs no KMS call while a transaction or row lock is held.
11. Database deadlock/serialization retry retains the same attempt ID and does not mint multiple credential pairs.
12. AEAD tampering tests cover ciphertext, nonce, tag, wrapped DEK, key version, AAD version, session/family/attempt IDs, token digest, expiry, and response format version.
13. Key rotation tests verify old records decrypt only while their referenced key version is retained, and new records use the active version.
14. Cleanup lag, batch deletion, and expired-record reads never extend replay eligibility.
15. Log, trace, metrics, crash-report, audit, and error-response tests assert that no credentials, plaintext DEKs, or decrypted bodies escape.
16. Payload size limits and malformed stored-record encodings fail closed without excessive memory allocation.
17. Provider contract tests run against a deterministic fake KMS for unit/integration suites; staging additionally verifies the actual selected provider and IAM policy.

### Revised rollout gates

1. Confirm hosting provider, deployment region, network path, workload identity/IAM model, PostgreSQL deployment, and operational owner.
2. Compare eligible managed KMS options for data residency, availability, latency, key-version retention, auditability, IAM granularity, quotas, and cost. Do not select or provision a provider until these facts are known and the owner explicitly approves any paid or sensitive setup.
3. Review this threat model, transaction ordering, replay TTL, response format, and provider-neutral interface with backend/security owners.
4. Implement only in a separate feature branch after the key-management decision; add schema migration and tests without touching `main`.
5. Deploy backend support to non-production staging and verify real KMS permissions, rotation, outage behavior, revocation races, and backward compatibility.
6. Add the iOS `Idempotency-Key` header only after the staging contract is stable; persist one attempt ID securely across retries of the same operation.
7. Enable automatic retry only after staging evidence, mobile recovery tests, monitoring/alerts, and an explicit release approval.

This addendum is a design specification, not an authorization to implement, provision infrastructure, or change production. The numeric replay TTL, KMS provider, exact PostgreSQL schema, and final lock order remain open decisions requiring deployment facts and review.


## Schema-grounded persistence review — 2026-12-09

This section maps the proposed replay record to the repository's actual migration DDL. It is a documentation-only schema review; it does not create or apply a migration.

### Verified current schema

The migration inventory was read from `backend/database/migrations` on this branch. The latest numbered migration present is `019_user_profile_fields.sql`; the directory README says migrations are ordered SQL files, each run in its own transaction by the migration runner.

- `001_identity_and_sessions.sql` defines `sessions.id` as UUID primary key, `sessions.user_id` as UUID NOT NULL referencing `users(id) ON DELETE CASCADE`, `installation_id varchar(64)`, legacy `refresh_token_hash text NOT NULL UNIQUE`, `access_token_hash text UNIQUE` (added by migration 002), `expires_at timestamptz NOT NULL`, and nullable `revoked_at`. The session expiry check is `expires_at > created_at`.
- `002_session_token_rotation.sql` defines `refresh_tokens.id` as UUID primary key; `session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE`; `family_id uuid NOT NULL`; `token_hash text NOT NULL UNIQUE`; `created_at/expires_at timestamptz NOT NULL`; nullable `revoked_at`; and nullable self-reference `replaced_by uuid REFERENCES refresh_tokens(id)`. It enforces `expires_at > created_at` and indexes `session_id`, `family_id`, and `expires_at`.
- The migrations retain both `sessions.refresh_token_hash` and the normalized `refresh_tokens.token_hash`. The replay implementation must preserve the service's existing synchronization/update semantics for these fields; it must not assume one is redundant or remove either column.
- The inspected migrations do not define a composite unique key on `(session_id, family_id)` in `refresh_tokens`. Therefore a replay table must not invent a foreign key to that pair. `family_id` is a bound security attribute checked by the auth service and authenticated as AAD unless a separately reviewed parent key is introduced.
- Existing child tables such as `refresh_tokens` and `auth_device_challenges` use session foreign keys with `ON DELETE CASCADE`. A replay record scoped to a session should follow the same lifecycle with `session_id REFERENCES sessions(id) ON DELETE CASCADE`, so deleting a session cannot leave replayable credentials behind.

### Candidate table shape aligned to the observed DDL

Subject to KMS/provider review and implementation review, the future migration (next available migration number only after rechecking the branch) should use this logical shape:

| Column | Proposed PostgreSQL type / rule | Reason |
| --- | --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Immutable record identity; included in AAD |
| `session_id` | `uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE` | Session scope and lifecycle |
| `family_id` | `uuid NOT NULL` | Authenticated binding; no unsupported FK assumption |
| `attempt_id` | `uuid NOT NULL` | Client logical-attempt identity |
| `presented_token_hash` | `text NOT NULL` | Matches the existing refresh-token digest column type |
| `response_ciphertext` | `bytea NOT NULL` | Encrypted complete response bytes |
| `response_nonce` | `bytea NOT NULL CHECK (octet_length(response_nonce) = 12)` | AES-256-GCM 96-bit nonce |
| `response_tag` | `bytea NOT NULL CHECK (octet_length(response_tag) = 16)` | 128-bit GCM authentication tag |
| `wrapped_data_key` | `bytea NOT NULL` | Opaque provider-wrapped DEK bytes |
| `kms_key_version` | `text NOT NULL` | Immutable unwrap key-version identifier |
| `aad_version` | `smallint NOT NULL CHECK (aad_version > 0)` | Versioned AAD encoding |
| `response_format_version` | `smallint NOT NULL CHECK (response_format_version > 0)` | Versioned serialized HTTP response |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Server-created record time |
| `expires_at` | `timestamptz NOT NULL CHECK (expires_at > created_at)` | Hard replay deadline |

Required uniqueness: `UNIQUE (session_id, attempt_id)`. Required cleanup index: `(expires_at)`. Add an index on `presented_token_hash` only if the final query plan demonstrates a need; the normal retry lookup is scoped by session and attempt ID.

Do not add a `pending` state or `completed_at` merely for convenience. The intended write inserts a complete replay row in the same transaction as the successful token rotation; an uncommitted row is invisible, and a rolled-back transaction leaves no row. This makes row existence mean committed success. If implementation later requires pre-created/incomplete rows, that is a separate design change requiring explicit state constraints and tests.

The maximum ciphertext and wrapped-key sizes remain provider/response-contract decisions. Before migration, define strict application limits and corresponding database checks where stable bounds are known; do not guess a KMS ciphertext maximum. Do not constrain `presented_token_hash` to a guessed encoding/length until the exact digest encoding in the service is confirmed.

### Service-level confirmation of the two token-hash columns

The current `backend/src/modules/auth/session.service.ts` was inspected on `main` at the repository baseline used by this ADR:

- `tokenHash()` computes SHA-256 over the UTF-8 token and stores the lowercase hexadecimal digest. Both schema columns are `text`, and the service uses that same digest representation.
- Session creation writes the same initial refresh digest to `sessions.refresh_token_hash` and `refresh_tokens.token_hash` in one database transaction. The latter row also receives a newly generated `family_id`.
- Refresh preflight and authoritative token lookup query `refresh_tokens.token_hash`. On successful rotation, the service inserts the replacement row into `refresh_tokens`, marks the previous row revoked and sets `replaced_by`, then updates `sessions.refresh_token_hash` to the same new digest together with the access-token digest and session expiry.
- Logout revokes the session and all refresh-token rows for that session. Refresh-token reuse revokes the complete family and the owning session. Session expiry also revokes the family and session.
- Therefore, `refresh_tokens` is the token-history/family/reuse ledger, while `sessions.refresh_token_hash` is a synchronized current-session digest used by the existing session model. The replay table must not replace either responsibility. The successful replay transaction must preserve the existing insert-old-token-replacement/session-digest update atomicity and add the encrypted response row to that same transaction.
- The current service generates candidate access/refresh credentials before entering the authoritative rotation transaction. A future KMS integration must keep KMS network work outside the transaction, then revalidate all state under the existing user-first lock discipline before persisting any rotation.
- Existing integration tests verify hash-only session storage, rotation, reuse revocation, expiry, logout, parallel reuse, and concurrent refresh/logout. They do not validate idempotent replay because the feature is not implemented.

This is a source-code observation, not evidence that the code is deployed or that the tests were run in this pass.

### Migration safety and unresolved verification

- No foreign key to `refresh_tokens` is proposed: replay lifetime is session-scoped, while the exact old-token row lifecycle and family uniqueness are not represented by a suitable declared parent key in the inspected DDL.
- Session deletion cascade is consistent with existing session-child tables and prevents orphaned encrypted responses. Logout/revocation remains an application-level eligibility check; it must not rely on row deletion.
- No plaintext credential, unwrapped DEK, or response JSON column is permitted.
- Migration numbering, migration-runner behavior on the target database, role grants, exact digest encoding, and provider-specific wrapped-key limits must be rechecked before authoring executable SQL.
- The exact live PostgreSQL version and deployed schema have not been inspected. Repository migrations are source-of-truth evidence for this review, not proof that a particular database has applied them.
- No SQL migration, backend source, tests, API contract, iOS behavior, `main`, or Production environment was changed in this review.

## Concrete refresh request and lock plan — proposed, not implemented

The current controller and service were re-read to turn the design into an implementable sequence without changing runtime behavior:

- `AuthController.refresh()` currently reads only `RefreshSessionDto.refreshToken` from the JSON body and passes IP/user-agent context to `AuthService.refreshSession()`. It does not read `Idempotency-Key`. The existing strict DTO validation should remain unchanged; the new identifier belongs in the HTTP header, not the JSON body.
- The current service preflight query can be extended to return the candidate `user_id`, `session_id`, and `family_id` for the presented token digest. Treat these values only as hints. If the token is absent, do not call KMS.
- After a plausible preflight, create the envelope-encryption context before the authoritative transaction. Do not create a transaction or acquire a row lock before the KMS call.
- Proposed authoritative lock order for the replay implementation is `user → session → presented refresh-token row → refresh-attempt row`. This aligns with the existing logout path's user-then-session ordering and makes the attempt row last. The current refresh query uses one joined `FOR UPDATE OF rt, s` clause and its source comment says user → refresh token → session; PostgreSQL does not provide a separately documented order between the two joined rows here. Before implementation, replace that ambiguity with explicit lock statements and verify the final hierarchy with PostgreSQL integration tests across refresh, logout, session replacement, and family-revocation paths.
- Under those locks, revalidate ownership, status, session expiry/revocation, token hash, family, token expiry/revocation/replacement, and attempt binding. Only then generate or accept the new credential pair, serialize the stable response, encrypt locally, insert the replay record, rotate the token rows, update `sessions.refresh_token_hash` and access-token fields, and commit atomically.
- The replay row's family binding must match the locked token's family. A uniqueness conflict on `(session_id, attempt_id)` must roll back the attempted rotation; perform the duplicate lookup and any KMS unwrap/decrypt only after the transaction has ended, then run the short final eligibility revalidation transaction before returning the response.
- For same-family reuse revocation, preserve current semantics. If implementation introduces explicit pre-locking of multiple refresh-token rows, acquire them in deterministic primary-key order before bulk mutation; test this against concurrent refresh and logout.
- Header validation must reject a missing, malformed, or oversized UUID before service execution. Do not add an unvalidated header pass-through. The current iOS client does not yet send this header, so do not enable automatic retries until backend staging and the client contract are both verified.

This is a proposed algorithm derived from current source observations, not a claim that the header, lock refactor, KMS integration, replay table, or tests exist. No source, migration, API, client, `main`, or Production change was made.

## Baseline code audit: refresh/logout lock paths

The following observations were verified against the PR's stated `main` baseline (`862750be2fb570c4d67bc4d4121b311ab7c9d527`), not against a deployed environment:

- `SessionService.refresh()` first performs a non-locking token-hash lookup to obtain the user ID, then starts the authoritative transaction. It locks the active/age-verified user row with `FOR UPDATE`, then selects the matching refresh-token and session rows using `FOR UPDATE OF rt, s`. The source comment describes the order as user → refresh token → session, but the SQL locks both joined rows in one clause and does not independently demonstrate a deterministic token-before-session lock acquisition order.
- `SessionService.logout()` locks the user row with `FOR UPDATE`, updates/revokes the session, then revokes refresh-token rows. Both paths therefore acquire the user row first; that per-user serialization is an important existing concurrency property and must be preserved.
- The refresh controller currently reads only `RefreshSessionDto.refreshToken`; it does not read or validate `Idempotency-Key`. The global CORS configuration in `main.ts` already allows that header. Header allowlisting is not server-side validation and does not mean the protocol is implemented.
- `AuthModule` currently provides `SessionService` with `DatabaseService`; no response-protector/KMS provider is registered. The existing refresh path creates the next access/refresh tokens before entering its authoritative transaction and returns the token pair after the database transaction resolves. There is no encrypted response record or replay lookup.
- `refresh_tokens` has indexes on session, family, and expiry; the inspected migrations do not define an idempotency-response table or its uniqueness/expiry indexes.

### Required design consequence

Before adding an attempt-response row, write down and test one deterministic lock hierarchy that includes user, session, refresh token, and attempt record, then reconcile it with every existing path that revokes or mutates these rows. Preserve user-first serialization. Prefer explicit lock statements in a documented order rather than relying on a joined `FOR UPDATE OF` clause to imply order. The current code audit is limited to the auth module and matching repository search results; any future mutation path must be included before implementation.

No source code, migration, API behavior, client behavior, `main`, or Production was changed by this audit.


## Follow-up lock-path inventory: device credentials and account lifecycle

A second pass covered the complete current auth service set and repository searches for session/token mutations on the `main` baseline. The inventory below is a code observation, not a claim that every possible future module has been audited.

| Path | Observed row-lock sequence | Notes for refresh replay |
| --- | --- | --- |
| `SessionService.create` | user → (device credential, when applicable) → auth_login_state → existing sessions | User row serializes same-account session creation; expired session and refresh rows are revoked before inserting the replacement. |
| `SessionService.refresh` | user → joined refresh-token/session rows (`FOR UPDATE OF rt, s`) → family/session updates | The SQL clause does not specify a separately observable acquisition order between the two joined rows. |
| `SessionService.logout` | user → session update → refresh-token updates | User-first serialization is consistent with refresh and session creation. |
| `PasswordLockoutService.verifyAttempt` | user → auth_login_state | It does not mutate sessions, but shares the account-level serialization point. |
| `AuthService.setPassword` | non-locking grant/user preflight; then user → onboarding grant | No session mutation in this transaction. |
| `DeviceCredentialService.register` | user → session → registration challenge; then challenge invalidation and credential upsert | Same-account serialization is via user lock. The later credential upsert means secondary resource order is not a single canonical sequence. |
| `DeviceCredentialService.createLoginChallenge` | user → device credential → challenge insert | User-first; challenge issuance is serialized with credential revocation. |
| `DeviceCredentialService.verifyLoginProof` | non-locking challenge hint; then user → device credential → challenge | Revalidates challenge after taking the user and credential locks. |
| `DeviceCredentialService.revokeCredential` | user → session → device credential → challenge updates | User-first; secondary order differs from login proof and registration. |
| `DeviceCredentialService.createRegistrationChallenge` | session only → registration challenge insert | **Exception:** this method does not lock the user row before locking the session. It can race with logout/session revocation; the later registration endpoint revalidates the session, so a stale challenge must not authorize registration. Normalize this path to user → session before extending the protocol. |
| `SessionService.authenticate` | non-locking read | It only identifies a currently valid bearer session. Mutating endpoints must continue to revalidate under their transaction locks. |

Repository search found the application-level session revocation/update statements in `SessionService`; the additional matches were migration definitions, documentation, and tests. Refresh-token row updates were likewise concentrated in `SessionService`. This search is useful evidence but is not a substitute for reviewing future migrations, administrative tooling, raw SQL, or new modules.

### Refined lock-order conclusion

The current implementation has a strong same-account serialization mechanism: the main mutating auth flows lock the owning `users` row first. That row lock is the primary reason the observed differences in secondary row order do not currently create competing same-user lock cycles between those flows. Do not overstate the finding as a proven global deadlock absence: the registration-challenge path is session-first, future code may bypass the user lock, and joined-row locking does not document token-versus-session order.

For the replay implementation, require the following explicit hierarchy for every operation that mutates or authorizes a replay record:

1. owning user row;
2. session row;
3. refresh-token row(s), in a deterministic order (e.g. stable primary-key order when more than one row is locked);
4. refresh-attempt response row.

Credential/challenge rows are outside the refresh replay hierarchy but should also be acquired only after the user row in any transaction that mutates them. Refactor `createRegistrationChallenge` to user-first and make its session check authoritative inside the transaction. Where refresh needs both session and token locks, prefer separate explicit lock statements in the documented order rather than relying on a joined `FOR UPDATE OF rt, s` clause. Confirm actual PostgreSQL lock behavior with integration tests before declaring the hierarchy enforced.

### Additional race tests required

- Registration challenge issuance races with logout: if logout commits first, no challenge may authorize later registration; if challenge issuance commits first, registration must still reject after logout.
- Every session-mutating endpoint is tested against refresh and logout while preserving user-first serialization.
- Multiple refresh-token rows in one family are locked in deterministic order during reuse revocation; concurrent refreshes from different accounts do not share lock resources.
- Add a static/code-search guard or review checklist so new `UPDATE sessions`, `UPDATE refresh_tokens`, or attempt-record mutations cannot bypass the lock protocol.

No executable source, SQL migration, client behavior, `main`, or Production was changed by this inventory.


## Existing integration-test coverage and remaining acceptance gaps

The baseline test files were inspected (test source only; no test command was run in this documentation-only pass).

### Existing session tests

`backend/test/session.service.spec.ts` already contains integration cases for:

- session creation stores token hashes and enforces one active session;
- expired non-revoked session is revoked before replacement;
- refresh rotation and old-token reuse revoking the family;
- logout revoking the session and refresh credentials;
- refresh expiry revoking the session;
- access-token digest authentication and rejection after revocation;
- parallel reuse of one refresh token;
- concurrent refresh/logout leaving no live session or refresh token;
- parallel session creation for one account.

These are valuable baseline controls. In particular, the existing concurrent refresh/logout test already checks the final revoked state and zero active refresh tokens. It does not test an encrypted replay response because that feature is not implemented.

### Existing device credential tests

`backend/test/device-credential.integration.spec.ts` covers session-bound one-time registration proof, installation binding, generic and expiring device-login challenges, atomic single-use verification, and account-scoped challenge issuance limits. It also exercises a race between login-challenge issuance and credential revocation.

### New tests required before enabling replay

Add explicit integration tests for:

1. Same `Idempotency-Key` + same old-token digest, sequential retry: exact committed response bytes are returned within TTL.
2. Same key + same digest, concurrent requests across independent service instances: exactly one rotation, all successful callers receive the identical response.
3. Same key + different old-token digest or different session/family: no cached response disclosure.
4. Different keys + same old token: existing reuse detection and family revocation remain intact.
5. Retry after expiry or cleanup: no cached response; no extension of refresh lifetime.
6. Ciphertext/nonce/tag/wrapped-DEK/AAD tampering: fail closed with no token/session mutation.
7. KMS timeout, throttling, access denial and unavailable old key version: no partial rotation and no plaintext fallback.
8. Logout wins before replay's final authorization check: decrypted response is discarded.
9. Replay authorization wins first: verify the documented linearization point and subsequent logout revocation.
10. Concurrent attempts across two application processes using real PostgreSQL, not only an in-process mock.
11. KMS calls are proven absent while a database transaction or row lock is held (instrumented fake provider).
12. Log/trace/metrics assertions prove tokens, plaintext response and DEKs are never emitted.
13. Registration-challenge issuance racing with logout is covered, and the endpoint is changed to user-first before the replay lock hierarchy is considered complete.

### Test execution status

No tests, migrations, build, or staging calls were executed during this documentation-only pass. The inspected package script is `tsx --test test/*.spec.ts`; the session/device integration suites require a configured `DATABASE_URL` and are skipped when the database fixture is unavailable. A passing CI run must be tied to the exact future implementation commit; existing baseline coverage must not be described as validation of the not-yet-implemented replay feature.
