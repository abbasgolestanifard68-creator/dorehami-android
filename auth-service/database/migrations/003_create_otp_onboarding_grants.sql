CREATE TABLE IF NOT EXISTS otp_onboarding_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hash char(64) NOT NULL,
  token_hash char(64) NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz NULL,
  CONSTRAINT otp_onboarding_grant_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_otp_onboarding_grants_active
  ON otp_onboarding_grants (token_hash, expires_at)
  WHERE consumed_at IS NULL;
