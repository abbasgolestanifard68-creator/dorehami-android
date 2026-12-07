-- Durable per-member read position for direct and group conversations.
CREATE UNIQUE INDEX IF NOT EXISTS uq_messages_conversation_id_id
  ON messages (conversation_id, id);

CREATE TABLE IF NOT EXISTS conversation_read_receipts (
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  last_read_message_id uuid NOT NULL,
  last_read_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id),
  CONSTRAINT fk_conversation_read_receipts_member
    FOREIGN KEY (conversation_id, user_id)
    REFERENCES conversation_members (conversation_id, user_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_conversation_read_receipts_message
    FOREIGN KEY (conversation_id, last_read_message_id)
    REFERENCES messages (conversation_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_conversation_read_receipts_user_updated
  ON conversation_read_receipts (user_id, updated_at DESC);

COMMENT ON TABLE conversation_read_receipts IS
  'Monotonic per-member read cursor. A receipt advances only to a message in the same conversation.';
