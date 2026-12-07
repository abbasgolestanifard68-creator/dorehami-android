-- Durable, account-scoped in-app notifications for moderation outcomes.
CREATE TABLE IF NOT EXISTS user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_key varchar(180) NOT NULL,
  notification_type varchar(64) NOT NULL
    CHECK (notification_type IN ('moderation.report_result', 'moderation.appeal_result')),
  title varchar(120) NOT NULL,
  body varchar(500) NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(data) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE (user_id, event_key)
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_inbox
  ON user_notifications (user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_user_notifications_unread
  ON user_notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

COMMENT ON TABLE user_notifications IS
  'Durable per-account in-app notifications. Moderation outcomes are inserted in the same transaction as the decision; users can only read or mark their own notifications.';
