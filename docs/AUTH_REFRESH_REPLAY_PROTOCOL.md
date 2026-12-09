# Refresh-token idempotent replay protocol

## Purpose

A refresh-token rotation can commit on the server while the HTTP response is lost. Retrying the old refresh token without request identity currently looks like token reuse and revokes the session family. This protocol lets the same logical request recover the exact original response for a short window.

## Request

`POST /v1/auth/session/refresh` with the existing JSON body:

```http
POST /v1/auth/session/refresh
Content-Type: application/json
Idempotency-Key: <43–128 character base64url random value>

{"refreshToken":"<current-refresh-token>"}
```

Clients must generate at least 32 cryptographically random bytes and encode them as unpadded base64url (normally 43 characters). Persist the key alongside the old refresh token in device-only secure storage **before** sending the request. A network retry for the same old token must reuse the same key. Do not reuse a key with a different refresh token. After the rotated token pair is durably saved, delete the pending key and create a fresh one for the next rotation.

The header is optional during compatibility rollout. Requests without it retain legacy one-shot rotation behavior and cannot recover a lost response.

## Server behavior

- First valid request rotates the token pair and atomically stores an encrypted copy of the exact response in the same database transaction.
- A retry with the same old refresh token and same key, while the replay record is valid, receives the exact same access token, refresh token, and expiry values.
- A different key for an already-rotated token remains a reuse attempt and revokes the refresh family.
- Replay records are valid for five minutes. After expiry, a retry is treated as reuse; clients must not retry indefinitely.
- A revoked or expired session is never restored by replay. Logout wins over a later replay attempt.
- If stored ciphertext fails authentication or cannot be decoded, the server returns HTTP 503 `REFRESH_REPLAY_UNAVAILABLE`; it does not revoke the session or return partial credentials.

## At-rest protection

The response is encrypted with AES-256-GCM. The encryption key is derived with HKDF-SHA-256 from both the original refresh token and the idempotency key. Associated data binds the envelope to hashes of both request values. The database stores only the SHA-256 hash of the idempotency key plus nonce, ciphertext, authentication tag, and expiry. Raw request tokens and raw response tokens are not persisted in the replay table. No new server-side master secret is introduced.

## Transaction and lock order

The existing order remains user row → refresh-token row → session row → replay row. User-row serialization makes concurrent duplicates with the same key converge on one stored response. Replay lookup occurs only after confirming the session has not been revoked or expired.

## Rollout requirements

1. Apply migration `006_refresh_token_replays.sql` before enabling clients that send the header.
2. Keep old clients compatible; they continue to use one-shot rotation.
3. Update iOS and Android clients to persist a pending key before network I/O, retry only with the same key, and clear it only after the new token pair is durably stored.
4. Test process termination between server commit and local Keychain write on real devices.
5. Do not claim production readiness until real staging tests cover response loss, duplicate requests, logout races, expiry, and Keychain persistence.

## Current scope

This PR implements the Backend protocol and database storage only. It does not update iOS/Android clients, run a staging migration, or deploy anything.