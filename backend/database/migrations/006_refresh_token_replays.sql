CREATE TABLE IF NOT EXISTS refresh_token_replays (
  refresh_token_id uuid PRIMARY KEY REFERENCES refresh_tokens(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  idempotency_key_hash text NOT NULL,
  nonce bytea NOT NULL CHECK (octet_length(nonce) = 12),
  ciphertext bytea NOT NULL,
  auth_tag bytea NOT NULL CHECK (octet_length(auth_tag) = 16),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_refresh_token_replays_expiry
  ON refresh_token_replays (expires_at);
