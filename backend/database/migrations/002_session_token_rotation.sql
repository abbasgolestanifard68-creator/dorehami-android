ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS access_token_hash text UNIQUE,
  ADD COLUMN IF NOT EXISTS access_expires_at timestamptz;

ALTER TABLE otp_challenges
  ADD COLUMN IF NOT EXISTS resend_after_at timestamptz;

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  family_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by uuid REFERENCES refresh_tokens(id),
  CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_session
  ON refresh_tokens (session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family
  ON refresh_tokens (family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expiry
  ON refresh_tokens (expires_at);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_resend
  ON otp_challenges (phone_e164, resend_after_at DESC);
