-- One-time, session-bound challenges for Android device public-key registration.
-- The client private key never leaves Android Keystore.
CREATE TABLE IF NOT EXISTS auth_device_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  installation_id varchar(64) NOT NULL,
  challenge_hash char(64) NOT NULL,
  purpose varchar(24) NOT NULL CHECK (purpose IN ('register')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_auth_device_challenges_active
  ON auth_device_challenges (user_id, session_id, expires_at)
  WHERE consumed_at IS NULL;

