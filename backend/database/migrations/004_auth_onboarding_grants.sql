-- One-time grants are created only by the trusted phone-verification flow.
-- This migration does not issue grants and does not enable OTP delivery.
CREATE TABLE IF NOT EXISTS auth_onboarding_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  installation_id varchar(64) NOT NULL,
  token_hash char(64) NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_auth_onboarding_grants_active
  ON auth_onboarding_grants (token_hash, expires_at)
  WHERE consumed_at IS NULL;
