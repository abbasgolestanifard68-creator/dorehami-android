-- Chat attachment retention policy foundation.
-- Direct: 24 hours from the first complete, server-confirmed recipient content delivery.
-- Group: 24 hours from the message send timestamp, regardless of views.
-- This migration is additive. It does not activate uploads or delete stored objects.

CREATE TABLE IF NOT EXISTS chat_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  message_id uuid REFERENCES chat_messages(id) ON DELETE RESTRICT,
  storage_key text NOT NULL UNIQUE,
  object_version_id text,
  mime_type varchar(127) NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 52428800),
  scan_status varchar(16) NOT NULL DEFAULT 'pending_scan'
    CHECK (scan_status IN ('pending_scan','scanning','clean','rejected')),
  first_delivered_at timestamptz,
  expires_at timestamptz,
  expired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (first_delivered_at IS NULL OR message_id IS NOT NULL),
  CHECK (expired_at IS NULL OR expires_at IS NOT NULL),
  CHECK (scan_status <> 'clean' OR object_version_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_chat_attachments_expiry
  ON chat_attachments(expires_at)
  WHERE expires_at IS NOT NULL AND expired_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_chat_attachments_conversation
  ON chat_attachments(conversation_id, created_at DESC);

CREATE OR REPLACE FUNCTION set_chat_attachment_group_expiry()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_kind varchar(12);
  v_message_conversation uuid;
  v_message_sender uuid;
  v_sent_at timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.message_id IS NOT NULL AND NEW.message_id IS DISTINCT FROM OLD.message_id THEN
    RAISE EXCEPTION 'attachment cannot be reassigned to another message'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.message_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT cv.kind, m.conversation_id, m.sender_user_id, m.created_at
    INTO v_kind, v_message_conversation, v_message_sender, v_sent_at
  FROM chat_messages m
  JOIN conversations cv ON cv.id = m.conversation_id
  WHERE m.id = NEW.message_id;

  IF NOT FOUND
     OR v_message_conversation <> NEW.conversation_id
     OR v_message_sender <> NEW.sender_user_id THEN
    RAISE EXCEPTION 'attachment message/conversation/sender mismatch'
      USING ERRCODE = '23514';
  END IF;

  IF v_kind = 'group' THEN
    NEW.expires_at := v_sent_at + interval '24 hours';
  ELSE
    NEW.expires_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_chat_attachment_group_expiry ON chat_attachments;
CREATE TRIGGER trg_chat_attachment_group_expiry
BEFORE INSERT OR UPDATE OF message_id, conversation_id, sender_user_id
ON chat_attachments
FOR EACH ROW
EXECUTE FUNCTION set_chat_attachment_group_expiry();

CREATE TABLE IF NOT EXISTS chat_attachment_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attachment_id uuid NOT NULL REFERENCES chat_attachments(id) ON DELETE RESTRICT,
  recipient_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  delivered_bytes bigint NOT NULL CHECK (delivered_bytes > 0),
  delivered_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attachment_id, recipient_user_id)
);

CREATE OR REPLACE FUNCTION record_chat_attachment_delivery(
  p_attachment_id uuid,
  p_recipient_user_id uuid,
  p_delivered_bytes bigint
)
RETURNS TABLE(first_delivered_at timestamptz, expires_at timestamptz)
LANGUAGE plpgsql
AS $$
DECLARE
  v_kind varchar(12);
  v_sender uuid;
  v_size bigint;
BEGIN
  IF p_delivered_bytes IS NULL OR p_delivered_bytes <= 0 THEN
    RAISE EXCEPTION 'successful content delivery must include a positive byte count'
      USING ERRCODE = '22023';
  END IF;

  SELECT cv.kind, a.sender_user_id, a.size_bytes
    INTO v_kind, v_sender, v_size
  FROM chat_attachments a
  JOIN conversations cv ON cv.id = a.conversation_id
  JOIN conversation_members cm
    ON cm.conversation_id = a.conversation_id
   AND cm.user_id = p_recipient_user_id
  WHERE a.id = p_attachment_id
    AND a.scan_status = 'clean'
    AND a.message_id IS NOT NULL
    AND (a.expires_at IS NULL OR a.expires_at > now())
    AND a.expired_at IS NULL
  FOR UPDATE OF a;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'attachment unavailable'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_sender = p_recipient_user_id THEN
    RAISE EXCEPTION 'sender cannot trigger recipient delivery retention'
      USING ERRCODE = '42501';
  END IF;

  IF p_delivered_bytes <> v_size THEN
    RAISE EXCEPTION 'content delivery is incomplete'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO chat_attachment_deliveries (
    attachment_id, recipient_user_id, delivered_bytes
  ) VALUES (
    p_attachment_id, p_recipient_user_id, p_delivered_bytes
  ) ON CONFLICT (attachment_id, recipient_user_id) DO NOTHING;

  IF v_kind = 'direct' THEN
    UPDATE chat_attachments a
       SET first_delivered_at = COALESCE(a.first_delivered_at, now()),
           expires_at = COALESCE(a.expires_at, now() + interval '24 hours')
     WHERE a.id = p_attachment_id;
  END IF;

  RETURN QUERY
  SELECT a.first_delivered_at, a.expires_at
  FROM chat_attachments a
  WHERE a.id = p_attachment_id;
END;
$$;

COMMENT ON TABLE chat_attachments IS
  'Private chat attachment metadata. Direct retention: 24h after first complete recipient delivery; group retention: 24h from message send. Physical object deletion requires a version-aware storage worker.';
