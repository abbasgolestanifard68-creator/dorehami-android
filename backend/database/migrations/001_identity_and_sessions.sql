BEGIN;

CREATE TABLE IF NOT EXISTS otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 varchar(16) NOT NULL,
  installation_id varchar(64) NOT NULL,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 10),
  consumed_at timestamptz,
  invalidated_at timestamptz,
  request_ip inet,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_phone_created
  ON otp_challenges (phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_challenges_expiry
  ON otp_challenges (expires_at);

-- Accounts are inserted only after server-side phone OTP verification and age-gate approval.
-- Date of birth is intentionally not stored by this initial schema.
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 varchar(16) NOT NULL UNIQUE,
  phone_verified_at timestamptz NOT NULL,
  age_verified_at timestamptz NOT NULL,
  age_policy_version varchar(32) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  installation_id varchar(64) NOT NULL,
  refresh_token_hash text NOT NULL UNIQUE,
  ip_address inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoke_reason varchar(64),
  CHECK (expires_at > created_at)
);

-- Enforces one non-revoked session per account. Expired sessions must be revoked
-- transactionally before a new session is created.
CREATE UNIQUE INDEX IF NOT EXISTS uq_sessions_one_nonrevoked_per_user
  ON sessions (user_id)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_expiry
  ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS login_attempts (
  id bigserial PRIMARY KEY,
  phone_e164 varchar(16),
  installation_id varchar(64),
  request_ip inet,
  outcome varchar(24) NOT NULL
    CHECK (outcome IN ('otp_requested', 'otp_rejected', 'login_succeeded', 'login_failed', 'rate_limited')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_phone_created
  ON login_attempts (phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip_created
  ON login_attempts (request_ip, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action varchar(96) NOT NULL,
  target_type varchar(64),
  target_id varchar(128),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_ip inet,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created
  ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created
  ON audit_logs (actor_user_id, created_at DESC);

COMMIT;
