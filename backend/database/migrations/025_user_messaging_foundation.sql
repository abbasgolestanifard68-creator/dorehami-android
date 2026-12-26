-- User-to-user conversations are separate from support tickets and support chat.
-- This migration only creates persistence primitives; no API or client feature is enabled.
ALTER TABLE user_privacy_settings
  ADD COLUMN IF NOT EXISTS private_message_visibility varchar(16) NOT NULL DEFAULT 'everyone'
    CHECK (private_message_visibility IN ('everyone', 'friends_only', 'nobody'));
CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_type varchar(16) NOT NULL
    CHECK (conversation_type IN ('direct', 'group', 'channel')),
  title varchar(120),
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  direct_user_low uuid REFERENCES users(id) ON DELETE RESTRICT,
  direct_user_high uuid REFERENCES users(id) ON DELETE RESTRICT,
  next_message_sequence bigint NOT NULL DEFAULT 1 CHECK (next_message_sequence > 0),
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (conversation_type = 'direct'
      AND direct_user_low IS NOT NULL
      AND direct_user_high IS NOT NULL
      AND direct_user_low < direct_user_high
      AND title IS NULL)
    OR
    (conversation_type IN ('group', 'channel')
      AND direct_user_low IS NULL
      AND direct_user_high IS NULL)
  ),
  CHECK (title IS NULL OR length(btrim(title)) BETWEEN 1 AND 120)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_direct_pair
  ON conversations(direct_user_low, direct_user_high)
  WHERE conversation_type = 'direct';
CREATE INDEX IF NOT EXISTS idx_conversations_recent
  ON conversations(last_message_at DESC NULLS LAST, id DESC);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  member_role varchar(16) NOT NULL DEFAULT 'member'
    CHECK (member_role IN ('owner', 'admin', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  last_read_sequence bigint NOT NULL DEFAULT 0 CHECK (last_read_sequence >= 0),
  notifications_muted_until timestamptz,
  PRIMARY KEY (conversation_id, user_id),
  CHECK (left_at IS NULL OR left_at >= joined_at)
);
CREATE INDEX IF NOT EXISTS idx_conversation_members_user_active
  ON conversation_members(user_id, conversation_id)
  WHERE left_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_conversation_members_active_conversation
  ON conversation_members(conversation_id, user_id)
  WHERE left_at IS NULL;

CREATE TABLE IF NOT EXISTS conversation_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  client_message_id varchar(128) NOT NULL
    CHECK (client_message_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  message_type varchar(16) NOT NULL DEFAULT 'text'
    CHECK (message_type IN ('text')),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, sequence),
  UNIQUE (conversation_id, sender_user_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_conversation_messages_history
  ON conversation_messages(conversation_id, sequence DESC);
CREATE INDEX IF NOT EXISTS idx_conversation_messages_sender_created
  ON conversation_messages(sender_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_user_message_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $user_message_history$
BEGIN
  RAISE EXCEPTION 'user message history records are append-only';
END;
$user_message_history$;

DROP TRIGGER IF EXISTS trg_conversation_messages_append_only ON conversation_messages;
CREATE TRIGGER trg_conversation_messages_append_only
BEFORE UPDATE OR DELETE ON conversation_messages
FOR EACH ROW EXECUTE FUNCTION prevent_user_message_history_mutation();

COMMENT ON TABLE conversations IS
  'Private direct, group, and channel conversation containers. Support tickets and support chat are stored separately.';
COMMENT ON TABLE conversation_members IS
  'Membership and read cursors. Every message read/send operation must re-check active membership and block/privacy rules.';
COMMENT ON TABLE conversation_messages IS
  'Append-only user-to-user text message history with per-sender idempotency. Authorization and internal-link policy are enforced by the API, not this table.';
