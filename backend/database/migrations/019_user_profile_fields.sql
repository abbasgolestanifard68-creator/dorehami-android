-- Additive profile fields required by the username-based registration flow.
-- Existing user records remain intact; profile fields are nullable for legacy accounts.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS first_name varchar(80),
  ADD COLUMN IF NOT EXISTS last_name varchar(80),
  ADD COLUMN IF NOT EXISTS gender varchar(16),
  ADD COLUMN IF NOT EXISTS instagram_id varchar(30);

ALTER TABLE users
  ADD CONSTRAINT chk_users_gender
  CHECK (gender IS NULL OR gender IN ('male', 'female'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_instagram_id_lower
  ON users (lower(instagram_id))
  WHERE instagram_id IS NOT NULL AND btrim(instagram_id) <> '';

COMMENT ON COLUMN users.instagram_id IS
  'Optional public Instagram handle; uniqueness is case-insensitive and ownership is not verified.';
