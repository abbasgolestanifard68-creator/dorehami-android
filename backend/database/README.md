# Initial identity schema

Migration 001_identity_and_sessions.sql establishes the first identity/security slice:
- OTP challenge records store a one-way code hash, expiry, attempt count, and consumed/invalidated timestamps. Plain OTP values must never be persisted.
- User accounts can only be inserted after OTP verification and server-side age-gate approval. The schema stores verification evidence/policy version, not date of birth.
- A unique verified phone number is enforced by users.phone_e164.
- One non-revoked session per user is enforced by a partial unique index. Expired sessions must be revoked transactionally before a new session is created.
- Refresh tokens are stored as hashes, never raw values. Migration 002 adds refresh-token history and hashed access-token fields for future rotation/revocation enforcement.
- IP fields use PostgreSQL inet; IP is an observed risk signal and must not be treated as immutable because mobile networks change.
- Login attempts and audit logs are separate from application messages.

Run npm run migrate from the backend directory. The migration runner records applied files in schema_migrations and applies each file transactionally. It is not run automatically at application startup.

This migration is not connected to the NestJS runtime. No OTP provider, challenge store, account-creation transaction, session issuance or refresh-token rotation is operational yet. Add those with integration tests before declaring database-backed auth operational.

Never run migrations against production without owner approval, backup, a reviewed rollback/forward-fix plan and a verified restore point.
