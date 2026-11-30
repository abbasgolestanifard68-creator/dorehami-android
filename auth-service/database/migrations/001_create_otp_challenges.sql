CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 varchar(16) NOT NULL,
  code_hash char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at timestamptz NULL,
  invalidated_at timestamptz NULL,
  CONSTRAINT otp_challenge_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_phone_created
  ON otp_challenges (phone_e164, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_active
  ON otp_challenges (phone_e164, expires_at)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;
