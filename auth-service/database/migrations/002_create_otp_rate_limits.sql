CREATE TABLE IF NOT EXISTS otp_rate_limits (
  scope varchar(16) NOT NULL CHECK (scope IN ('phone', 'ip')),
  key_hash char(64) NOT NULL,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  PRIMARY KEY (scope, key_hash)
);

CREATE INDEX IF NOT EXISTS idx_otp_rate_limits_window
  ON otp_rate_limits (window_started_at);
