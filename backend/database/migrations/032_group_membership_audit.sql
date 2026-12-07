-- Auditable group administration. Additive only; never applied automatically to live databases.
CREATE TABLE IF NOT EXISTS group_membership_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  target_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  event_type varchar(24) NOT NULL CHECK (event_type IN ('member_added','member_removed','member_left','title_changed','owner_transferred')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_group_membership_events_conversation ON group_membership_events (conversation_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_group_membership_events_actor ON group_membership_events (actor_user_id, created_at DESC);
COMMENT ON TABLE group_membership_events IS 'Append-only audit trail for group membership and ownership changes; events share the membership transaction.';
-- A group can have only one active owner at a time.
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversation_active_group_owner
  ON conversation_members (conversation_id)
  WHERE member_role = 'owner' AND left_at IS NULL;
