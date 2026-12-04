-- Immutable audit trail for explicit acceptance of the published terms version.
CREATE TABLE IF NOT EXISTS user_terms_acceptances (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  terms_version varchar(20) NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  client_ip text,
  user_agent text,
  CONSTRAINT uq_user_terms_acceptance UNIQUE (user_id, terms_version)
);

CREATE INDEX IF NOT EXISTS idx_user_terms_acceptances_user_time
  ON user_terms_acceptances (user_id, accepted_at DESC);

COMMENT ON TABLE user_terms_acceptances IS
  'Append-only record of the terms version explicitly accepted during account registration or re-consent.';
