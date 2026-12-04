-- Additive migration for the username/password authentication transition.
-- Existing phone-based accounts and their data are retained. New accounts may
-- omit phone data; legacy phone columns remain available for old records.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS username varchar(30),
  ADD COLUMN IF NOT EXISTS date_of_birth date;

-- Phone verification is no longer a prerequisite for newly created accounts.
-- Existing phone values and verification timestamps are intentionally preserved.
ALTER TABLE users
  ALTER COLUMN phone_e164 DROP NOT NULL,
  ALTER COLUMN phone_verified_at DROP NOT NULL;

-- Store usernames in canonical lowercase form at the API boundary and enforce
-- case-insensitive uniqueness in PostgreSQL as the final source of truth.
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username_lower
  ON users (lower(username))
  WHERE username IS NOT NULL;

ALTER TABLE users
  ADD CONSTRAINT chk_users_username_format
  CHECK (username IS NULL OR username ~ '^[A-Za-z0-9_]{3,30}$');

ALTER TABLE users
  ADD CONSTRAINT chk_users_date_of_birth_not_future
  CHECK (date_of_birth IS NULL OR date_of_birth <= CURRENT_DATE);

COMMENT ON COLUMN users.username IS
  'Unique case-insensitive login identifier; nullable only for legacy accounts during migration.';
COMMENT ON COLUMN users.date_of_birth IS
  'Date used by server-side 18+ eligibility enforcement; never used as a login credential.';
