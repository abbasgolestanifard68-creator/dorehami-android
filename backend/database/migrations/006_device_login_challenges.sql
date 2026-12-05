-- Extend the registration challenge store for passwordless device-signature login.
-- Registration challenges remain bound to an authenticated session.
-- Login challenges are bound to an active device credential and installation.
ALTER TABLE auth_device_challenges
  ALTER COLUMN session_id DROP NOT NULL;

ALTER TABLE auth_device_challenges
  DROP CONSTRAINT IF EXISTS auth_device_challenges_purpose_check;

ALTER TABLE auth_device_challenges
  ADD COLUMN IF NOT EXISTS credential_id uuid
    REFERENCES user_device_credentials(id) ON DELETE CASCADE;

ALTER TABLE auth_device_challenges
  ADD CONSTRAINT auth_device_challenges_purpose_check
  CHECK (purpose IN ('register', 'device_login'));

ALTER TABLE auth_device_challenges
  ADD CONSTRAINT auth_device_challenges_binding_check
  CHECK (
    (purpose = 'register' AND session_id IS NOT NULL AND credential_id IS NULL)
    OR
    (purpose = 'device_login' AND session_id IS NULL AND credential_id IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS idx_auth_device_challenges_login_active
  ON auth_device_challenges (credential_id, installation_id, expires_at)
  WHERE purpose = 'device_login' AND consumed_at IS NULL;
