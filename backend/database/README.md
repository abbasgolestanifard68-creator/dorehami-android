# Initial identity schema

Migration `001_identity_and_sessions.sql` establishes only the first identity/security slice:
- OTP challenge records store a one-way code hash, expiry, attempt count and consumed/invalidated timestamps. Plain OTP values must never be persisted.
- User accounts can only be inserted after OTP verification and server-side age-gate approval. The schema stores verification evidence/policy version, not date of birth.
- A unique verified phone number is enforced by `users.phone_e164`.
- One non-revoked session per user is enforced by a partial unique index. Session creation must revoke expired sessions transactionally before inserting a new one.
- Refresh tokens are stored as hashes, never raw values.
- IP fields use PostgreSQL `inet`; IP is an observed risk signal and must not be treated as an immutable identity because mobile networks change IPs.
- Login attempts and audit logs are separate from application messages.

## Not yet implemented
This migration is not connected to the NestJS runtime yet. No database URL, production database, migration runner, OTP provider, account-creation transaction or session issuance is configured. Add migration execution and integration tests before declaring database-backed auth operational.

## Apply in a disposable local PostgreSQL database
```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/database/migrations/001_identity_and_sessions.sql
```

Never run migrations against production without owner approval, backup, reviewed rollback/forward-fix plan and a verified restore point.
