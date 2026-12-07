-- Durable outbox for realtime fan-out. No network delivery or worker is enabled by this migration.
CREATE TABLE IF NOT EXISTS messaging_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type varchar(40) NOT NULL CHECK (event_type IN ('message.created')),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE RESTRICT,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_until timestamptz,
  lock_token uuid,
  last_error_code varchar(80),
  UNIQUE (event_type, message_id),
  CHECK ((locked_until IS NULL) = (lock_token IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_messaging_outbox_pending ON messaging_outbox (created_at, id) WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_messaging_outbox_expired_leases ON messaging_outbox (locked_until) WHERE published_at IS NULL AND locked_until IS NOT NULL;
CREATE OR REPLACE FUNCTION enqueue_messaging_message_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE outbox_id uuid;
BEGIN
  INSERT INTO messaging_outbox (event_type, conversation_id, message_id, payload)
  VALUES ('message.created', NEW.conversation_id, NEW.id,
    jsonb_build_object('conversationId', NEW.conversation_id, 'messageId', NEW.id, 'createdAt', NEW.created_at))
  ON CONFLICT (event_type, message_id) DO NOTHING
  RETURNING id INTO outbox_id;
  IF outbox_id IS NOT NULL THEN PERFORM pg_notify('dorehami_message_events', outbox_id::text); END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_enqueue_messaging_message_event ON messages;
CREATE TRIGGER trg_enqueue_messaging_message_event AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION enqueue_messaging_message_event();
COMMENT ON TABLE messaging_outbox IS 'Transactional outbox. Identifier-only payload; recipients fetch content through membership-authorized API.';