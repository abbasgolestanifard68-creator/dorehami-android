-- Private and group messaging foundation. Additive only; never applied to a live database by this change.
CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind varchar(12) NOT NULL CHECK (kind IN ('direct', 'group')),
  title varchar(80),
  direct_user_low uuid REFERENCES users(id) ON DELETE RESTRICT,
  direct_user_high uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'direct'
      AND title IS NULL
      AND direct_user_low IS NOT NULL
      AND direct_user_high IS NOT NULL
      AND direct_user_low < direct_user_high)
    OR
    (kind = 'group'
      AND title IS NOT NULL
      AND length(btrim(title)) BETWEEN 1 AND 80
      AND direct_user_low IS NULL
      AND direct_user_high IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_direct_pair
  ON conversations (direct_user_low, direct_user_high)
  WHERE kind = 'direct';

CREATE INDEX IF NOT EXISTS idx_conversations_updated
  ON conversations (updated_at DESC);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  member_role varchar(12) NOT NULL DEFAULT 'member'
    CHECK (member_role IN ('owner', 'admin', 'member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY (conversation_id, user_id),
  CHECK (left_at IS NULL OR left_at >= joined_at)
);

CREATE INDEX IF NOT EXISTS idx_conversation_members_user_active
  ON conversation_members (user_id, joined_at DESC)
  WHERE left_at IS NULL;

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body varchar(4000) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(btrim(body)) BETWEEN 1 AND 4000)
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON messages (conversation_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_messages_sender_created
  ON messages (sender_user_id, created_at DESC);

COMMENT ON TABLE conversations IS
  'Private direct conversations and group conversations. Membership is required for every read and send.';
COMMENT ON TABLE conversation_members IS
  'Conversation membership history. Leaving is represented by left_at; membership rows are not hard-deleted by ordinary flows.';
COMMENT ON TABLE messages IS
  'Text-only private/group messages. Attachments, voice, delivery receipts and realtime transport are separate future capabilities.';
