CREATE TABLE IF NOT EXISTS group_chat_blocked_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term varchar(80) NOT NULL,
  normalized_term varchar(160) NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(btrim(term)) BETWEEN 2 AND 80),
  CHECK (length(normalized_term) BETWEEN 2 AND 160)
);

CREATE UNIQUE INDEX IF NOT EXISTS group_chat_blocked_terms_active_unique
  ON group_chat_blocked_terms(normalized_term)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS group_chat_blocked_terms_active_lookup
  ON group_chat_blocked_terms(is_active, normalized_term);

COMMENT ON TABLE group_chat_blocked_terms IS
  'Owner/moderator-managed terms used only for group-message text filtering. Direct/private messages are not checked against this table.';
