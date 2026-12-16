-- Persistent support ticketing and support-chat schema. Separate from user-to-user messaging.
CREATE TABLE IF NOT EXISTS support_queues (
  queue_key varchar(48) PRIMARY KEY
    CHECK (queue_key IN ('user_support', 'acquisition_support', 'finance')),
  display_name varchar(128) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO support_queues(queue_key, display_name) VALUES
  ('user_support', 'پشتیبانی کاربران'),
  ('acquisition_support', 'پشتیبانی مدیران جذب'),
  ('finance', 'پشتیبانی مالی')
ON CONFLICT (queue_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number bigserial UNIQUE,
  queue_key varchar(48) NOT NULL REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  requester_kind varchar(24) NOT NULL CHECK (requester_kind IN ('user', 'acquisition_manager')),
  client_request_id varchar(128) NOT NULL CHECK (client_request_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  category varchar(40) NOT NULL CHECK (category IN (
    'account_login', 'profile', 'friends_messages', 'map_location',
    'subscriptions_payments', 'safety_report', 'acquisition_performance',
    'finance_settlement', 'suggestion', 'other'
  )),
  subject varchar(160) NOT NULL CHECK (length(btrim(subject)) BETWEEN 3 AND 160),
  status varchar(24) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'assigned', 'waiting_for_user', 'waiting_for_staff', 'resolved', 'closed')),
  priority varchar(16) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  assigned_to_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  next_message_sequence bigint NOT NULL DEFAULT 1 CHECK (next_message_sequence > 0),
  first_response_at timestamptz,
  last_message_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, queue_key),
  CHECK (
    (queue_key = 'user_support' AND requester_kind = 'user' AND category <> 'finance_settlement' AND category <> 'acquisition_performance')
    OR
    (queue_key = 'acquisition_support' AND requester_kind = 'acquisition_manager' AND category <> 'finance_settlement')
    OR
    (queue_key = 'finance' AND requester_kind = 'acquisition_manager' AND category = 'finance_settlement')
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_support_tickets_requester_client_request
  ON support_tickets(requester_user_id, client_request_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_requester_created
  ON support_tickets(requester_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_queue_status_created
  ON support_tickets(queue_key, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_assignee_status
  ON support_tickets(assigned_to_user_id, status, updated_at DESC)
  WHERE assigned_to_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_kind varchar(16) NOT NULL CHECK (sender_kind IN ('requester', 'staff')),
  client_message_id varchar(128) NOT NULL CHECK (client_message_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, sequence),
  UNIQUE (ticket_id, sender_user_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_history
  ON support_ticket_messages(ticket_id, sequence);

CREATE TABLE IF NOT EXISTS support_internal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  author_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_internal_notes_ticket_created
  ON support_internal_notes(ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS support_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL,
  queue_key varchar(48) NOT NULL REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  assigned_to_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason varchar(500) NOT NULL CHECK (length(btrim(reason)) > 0),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  unassigned_at timestamptz,
  FOREIGN KEY (ticket_id, queue_key) REFERENCES support_tickets(id, queue_key) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_support_assignments_active_ticket
  ON support_assignments(ticket_id) WHERE unassigned_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_support_assignments_assignee_created
  ON support_assignments(assigned_to_user_id, assigned_at DESC);

CREATE TABLE IF NOT EXISTS support_chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL UNIQUE,
  requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  queue_key varchar(48) NOT NULL REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'waiting_for_staff'
    CHECK (status IN ('waiting_for_staff', 'active', 'converted', 'ended')),
  next_message_sequence bigint NOT NULL DEFAULT 1 CHECK (next_message_sequence > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  FOREIGN KEY (ticket_id, queue_key) REFERENCES support_tickets(id, queue_key) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_support_chat_sessions_queue_status
  ON support_chat_sessions(queue_key, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS support_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES support_chat_sessions(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_kind varchar(16) NOT NULL CHECK (sender_kind IN ('requester', 'staff')),
  client_message_id varchar(128) NOT NULL CHECK (client_message_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, sequence),
  UNIQUE (session_id, sender_user_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_support_chat_messages_history
  ON support_chat_messages(session_id, sequence);

CREATE TABLE IF NOT EXISTS support_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  storage_key varchar(256) NOT NULL UNIQUE,
  detected_mime varchar(128) NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  scan_status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (scan_status IN ('pending', 'clean', 'quarantined')),
  scanned_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (scan_status <> 'clean' OR scanned_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_support_attachments_ticket_created
  ON support_attachments(ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS support_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tag_key varchar(48) NOT NULL UNIQUE,
  label varchar(96) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_ticket_tags (
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  tag_id uuid NOT NULL REFERENCES support_tags(id) ON DELETE RESTRICT,
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticket_id, tag_id)
);

CREATE TABLE IF NOT EXISTS support_sla_policies (
  queue_key varchar(48) PRIMARY KEY REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  first_response_minutes integer CHECK (first_response_minutes > 0),
  resolution_minutes integer CHECK (resolution_minutes > 0),
  is_active boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_audit_events (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ticket_id uuid REFERENCES support_tickets(id) ON DELETE SET NULL,
  queue_key varchar(48) REFERENCES support_queues(queue_key) ON DELETE SET NULL,
  action varchar(64) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_audit_events_ticket_created
  ON support_audit_events(ticket_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_audit_events_actor_created
  ON support_audit_events(actor_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_support_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $support_history$
BEGIN
  RAISE EXCEPTION 'support history records are append-only';
END;
$support_history$;

DROP TRIGGER IF EXISTS trg_support_ticket_messages_append_only ON support_ticket_messages;
CREATE TRIGGER trg_support_ticket_messages_append_only
BEFORE UPDATE OR DELETE ON support_ticket_messages
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_internal_notes_append_only ON support_internal_notes;
CREATE TRIGGER trg_support_internal_notes_append_only
BEFORE UPDATE OR DELETE ON support_internal_notes
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_chat_messages_append_only ON support_chat_messages;
CREATE TRIGGER trg_support_chat_messages_append_only
BEFORE UPDATE OR DELETE ON support_chat_messages
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_audit_events_append_only ON support_audit_events;
CREATE TRIGGER trg_support_audit_events_append_only
BEFORE UPDATE OR DELETE ON support_audit_events
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

COMMENT ON TABLE support_tickets IS
  'Customer support tickets; user and acquisition-manager queues are separated and scoped by requester ownership.';
COMMENT ON TABLE support_internal_notes IS
  'Staff-only notes stored separately from customer-visible messages and serializers.';
COMMENT ON TABLE support_chat_sessions IS
  'Persistent support chat sessions linked to one ticket; independent from user-to-user messaging.';
COMMENT ON TABLE support_attachments IS
  'Attachment metadata only; upload stays disabled until secure storage and malware scanning are configured.';
COMMENT ON TABLE support_sla_policies IS
  'No response-time promises are active until the owner approves SLA targets.';
),
  category varchar(40) NOT NULL CHECK (category IN (
    'account_login', 'profile', 'friends_messages', 'map_location',
    'subscriptions_payments', 'safety_report', 'acquisition_performance',
    'finance_settlement', 'suggestion', 'other'
  )),
  subject varchar(160) NOT NULL CHECK (length(btrim(subject)) BETWEEN 3 AND 160),
  status varchar(24) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'assigned', 'waiting_for_user', 'waiting_for_staff', 'resolved', 'closed')),
  priority varchar(16) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  assigned_to_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  next_message_sequence bigint NOT NULL DEFAULT 1 CHECK (next_message_sequence > 0),
  first_response_at timestamptz,
  last_message_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (queue_key = 'user_support' AND requester_kind = 'user' AND category <> 'finance_settlement' AND category <> 'acquisition_performance')
    OR
    (queue_key = 'acquisition_support' AND requester_kind = 'acquisition_manager' AND category <> 'finance_settlement')
    OR
    (queue_key = 'finance' AND requester_kind = 'acquisition_manager' AND category = 'finance_settlement')
  )
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_requester_created
  ON support_tickets(requester_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_queue_status_created
  ON support_tickets(queue_key, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_assignee_status
  ON support_tickets(assigned_to_user_id, status, updated_at DESC)
  WHERE assigned_to_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_kind varchar(16) NOT NULL CHECK (sender_kind IN ('requester', 'staff')),
  client_message_id varchar(128) NOT NULL CHECK (client_message_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, sequence),
  UNIQUE (ticket_id, sender_user_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_history
  ON support_ticket_messages(ticket_id, sequence);

CREATE TABLE IF NOT EXISTS support_internal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  author_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_internal_notes_ticket_created
  ON support_internal_notes(ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS support_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  queue_key varchar(48) NOT NULL REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  assigned_to_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason varchar(500) NOT NULL CHECK (length(btrim(reason)) > 0),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  unassigned_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_support_assignments_active_ticket
  ON support_assignments(ticket_id) WHERE unassigned_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_support_assignments_assignee_created
  ON support_assignments(assigned_to_user_id, assigned_at DESC);

CREATE TABLE IF NOT EXISTS support_chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL UNIQUE REFERENCES support_tickets(id) ON DELETE RESTRICT,
  requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  queue_key varchar(48) NOT NULL REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'waiting_for_staff'
    CHECK (status IN ('waiting_for_staff', 'active', 'converted', 'ended')),
  next_message_sequence bigint NOT NULL DEFAULT 1 CHECK (next_message_sequence > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_support_chat_sessions_queue_status
  ON support_chat_sessions(queue_key, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS support_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES support_chat_sessions(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_kind varchar(16) NOT NULL CHECK (sender_kind IN ('requester', 'staff')),
  client_message_id varchar(128) NOT NULL CHECK (client_message_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, sequence),
  UNIQUE (session_id, sender_user_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_support_chat_messages_history
  ON support_chat_messages(session_id, sequence);

CREATE TABLE IF NOT EXISTS support_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  storage_key varchar(256) NOT NULL UNIQUE,
  detected_mime varchar(128) NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  scan_status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (scan_status IN ('pending', 'clean', 'quarantined')),
  scanned_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (scan_status <> 'clean' OR scanned_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_support_attachments_ticket_created
  ON support_attachments(ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS support_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tag_key varchar(48) NOT NULL UNIQUE,
  label varchar(96) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_ticket_tags (
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  tag_id uuid NOT NULL REFERENCES support_tags(id) ON DELETE RESTRICT,
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticket_id, tag_id)
);

CREATE TABLE IF NOT EXISTS support_sla_policies (
  queue_key varchar(48) PRIMARY KEY REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  first_response_minutes integer CHECK (first_response_minutes > 0),
  resolution_minutes integer CHECK (resolution_minutes > 0),
  is_active boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_audit_events (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ticket_id uuid REFERENCES support_tickets(id) ON DELETE SET NULL,
  queue_key varchar(48) REFERENCES support_queues(queue_key) ON DELETE SET NULL,
  action varchar(64) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_audit_events_ticket_created
  ON support_audit_events(ticket_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_audit_events_actor_created
  ON support_audit_events(actor_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_support_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $support_history$
BEGIN
  RAISE EXCEPTION 'support history records are append-only';
END;
$support_history$;

DROP TRIGGER IF EXISTS trg_support_ticket_messages_append_only ON support_ticket_messages;
CREATE TRIGGER trg_support_ticket_messages_append_only
BEFORE UPDATE OR DELETE ON support_ticket_messages
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_internal_notes_append_only ON support_internal_notes;
CREATE TRIGGER trg_support_internal_notes_append_only
BEFORE UPDATE OR DELETE ON support_internal_notes
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_chat_messages_append_only ON support_chat_messages;
CREATE TRIGGER trg_support_chat_messages_append_only
BEFORE UPDATE OR DELETE ON support_chat_messages
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_audit_events_append_only ON support_audit_events;
CREATE TRIGGER trg_support_audit_events_append_only
BEFORE UPDATE OR DELETE ON support_audit_events
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

COMMENT ON TABLE support_tickets IS
  'Customer support tickets; user and acquisition-manager queues are separated and scoped by requester ownership.';
COMMENT ON TABLE support_internal_notes IS
  'Staff-only notes stored separately from customer-visible messages and serializers.';
COMMENT ON TABLE support_chat_sessions IS
  'Persistent support chat sessions linked to one ticket; independent from user-to-user messaging.';
COMMENT ON TABLE support_attachments IS
  'Attachment metadata only; upload stays disabled until secure storage and malware scanning are configured.';
COMMENT ON TABLE support_sla_policies IS
  'No response-time promises are active until the owner approves SLA targets.';
),
  category varchar(40) NOT NULL CHECK (category IN (
    'account_login', 'profile', 'friends_messages', 'map_location',
    'subscriptions_payments', 'safety_report', 'acquisition_performance',
    'finance_settlement', 'suggestion', 'other'
  )),
  subject varchar(160) NOT NULL CHECK (length(btrim(subject)) BETWEEN 3 AND 160),
  status varchar(24) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'assigned', 'waiting_for_user', 'waiting_for_staff', 'resolved', 'closed')),
  priority varchar(16) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  assigned_to_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  next_message_sequence bigint NOT NULL DEFAULT 1 CHECK (next_message_sequence > 0),
  first_response_at timestamptz,
  last_message_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, queue_key),
  CHECK (
    (queue_key = 'user_support' AND requester_kind = 'user' AND category <> 'finance_settlement' AND category <> 'acquisition_performance')
    OR
    (queue_key = 'acquisition_support' AND requester_kind = 'acquisition_manager' AND category <> 'finance_settlement')
    OR
    (queue_key = 'finance' AND requester_kind = 'acquisition_manager' AND category = 'finance_settlement')
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_support_tickets_requester_client_request
  ON support_tickets(requester_user_id, client_request_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_requester_created
  ON support_tickets(requester_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_queue_status_created
  ON support_tickets(queue_key, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_assignee_status
  ON support_tickets(assigned_to_user_id, status, updated_at DESC)
  WHERE assigned_to_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_kind varchar(16) NOT NULL CHECK (sender_kind IN ('requester', 'staff')),
  client_message_id varchar(128) NOT NULL CHECK (client_message_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, sequence),
  UNIQUE (ticket_id, sender_user_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_history
  ON support_ticket_messages(ticket_id, sequence);

CREATE TABLE IF NOT EXISTS support_internal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  author_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_internal_notes_ticket_created
  ON support_internal_notes(ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS support_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL,
  queue_key varchar(48) NOT NULL REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  assigned_to_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason varchar(500) NOT NULL CHECK (length(btrim(reason)) > 0),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  unassigned_at timestamptz,
  FOREIGN KEY (ticket_id, queue_key) REFERENCES support_tickets(id, queue_key) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_support_assignments_active_ticket
  ON support_assignments(ticket_id) WHERE unassigned_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_support_assignments_assignee_created
  ON support_assignments(assigned_to_user_id, assigned_at DESC);

CREATE TABLE IF NOT EXISTS support_chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL UNIQUE,
  requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  queue_key varchar(48) NOT NULL REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'waiting_for_staff'
    CHECK (status IN ('waiting_for_staff', 'active', 'converted', 'ended')),
  next_message_sequence bigint NOT NULL DEFAULT 1 CHECK (next_message_sequence > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  FOREIGN KEY (ticket_id, queue_key) REFERENCES support_tickets(id, queue_key) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_support_chat_sessions_queue_status
  ON support_chat_sessions(queue_key, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS support_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES support_chat_sessions(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_kind varchar(16) NOT NULL CHECK (sender_kind IN ('requester', 'staff')),
  client_message_id varchar(128) NOT NULL CHECK (client_message_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, sequence),
  UNIQUE (session_id, sender_user_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_support_chat_messages_history
  ON support_chat_messages(session_id, sequence);

CREATE TABLE IF NOT EXISTS support_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  storage_key varchar(256) NOT NULL UNIQUE,
  detected_mime varchar(128) NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  scan_status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (scan_status IN ('pending', 'clean', 'quarantined')),
  scanned_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (scan_status <> 'clean' OR scanned_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_support_attachments_ticket_created
  ON support_attachments(ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS support_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tag_key varchar(48) NOT NULL UNIQUE,
  label varchar(96) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_ticket_tags (
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  tag_id uuid NOT NULL REFERENCES support_tags(id) ON DELETE RESTRICT,
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticket_id, tag_id)
);

CREATE TABLE IF NOT EXISTS support_sla_policies (
  queue_key varchar(48) PRIMARY KEY REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  first_response_minutes integer CHECK (first_response_minutes > 0),
  resolution_minutes integer CHECK (resolution_minutes > 0),
  is_active boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_audit_events (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ticket_id uuid REFERENCES support_tickets(id) ON DELETE SET NULL,
  queue_key varchar(48) REFERENCES support_queues(queue_key) ON DELETE SET NULL,
  action varchar(64) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_audit_events_ticket_created
  ON support_audit_events(ticket_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_audit_events_actor_created
  ON support_audit_events(actor_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_support_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $support_history$
BEGIN
  RAISE EXCEPTION 'support history records are append-only';
END;
$support_history$;

DROP TRIGGER IF EXISTS trg_support_ticket_messages_append_only ON support_ticket_messages;
CREATE TRIGGER trg_support_ticket_messages_append_only
BEFORE UPDATE OR DELETE ON support_ticket_messages
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_internal_notes_append_only ON support_internal_notes;
CREATE TRIGGER trg_support_internal_notes_append_only
BEFORE UPDATE OR DELETE ON support_internal_notes
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_chat_messages_append_only ON support_chat_messages;
CREATE TRIGGER trg_support_chat_messages_append_only
BEFORE UPDATE OR DELETE ON support_chat_messages
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_audit_events_append_only ON support_audit_events;
CREATE TRIGGER trg_support_audit_events_append_only
BEFORE UPDATE OR DELETE ON support_audit_events
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

COMMENT ON TABLE support_tickets IS
  'Customer support tickets; user and acquisition-manager queues are separated and scoped by requester ownership.';
COMMENT ON TABLE support_internal_notes IS
  'Staff-only notes stored separately from customer-visible messages and serializers.';
COMMENT ON TABLE support_chat_sessions IS
  'Persistent support chat sessions linked to one ticket; independent from user-to-user messaging.';
COMMENT ON TABLE support_attachments IS
  'Attachment metadata only; upload stays disabled until secure storage and malware scanning are configured.';
COMMENT ON TABLE support_sla_policies IS
  'No response-time promises are active until the owner approves SLA targets.';
),
  category varchar(40) NOT NULL CHECK (category IN (
    'account_login', 'profile', 'friends_messages', 'map_location',
    'subscriptions_payments', 'safety_report', 'acquisition_performance',
    'finance_settlement', 'suggestion', 'other'
  )),
  subject varchar(160) NOT NULL CHECK (length(btrim(subject)) BETWEEN 3 AND 160),
  status varchar(24) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'assigned', 'waiting_for_user', 'waiting_for_staff', 'resolved', 'closed')),
  priority varchar(16) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  assigned_to_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  next_message_sequence bigint NOT NULL DEFAULT 1 CHECK (next_message_sequence > 0),
  first_response_at timestamptz,
  last_message_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (queue_key = 'user_support' AND requester_kind = 'user' AND category <> 'finance_settlement' AND category <> 'acquisition_performance')
    OR
    (queue_key = 'acquisition_support' AND requester_kind = 'acquisition_manager' AND category <> 'finance_settlement')
    OR
    (queue_key = 'finance' AND requester_kind = 'acquisition_manager' AND category = 'finance_settlement')
  )
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_requester_created
  ON support_tickets(requester_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_queue_status_created
  ON support_tickets(queue_key, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_assignee_status
  ON support_tickets(assigned_to_user_id, status, updated_at DESC)
  WHERE assigned_to_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_kind varchar(16) NOT NULL CHECK (sender_kind IN ('requester', 'staff')),
  client_message_id varchar(128) NOT NULL CHECK (client_message_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, sequence),
  UNIQUE (ticket_id, sender_user_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_history
  ON support_ticket_messages(ticket_id, sequence);

CREATE TABLE IF NOT EXISTS support_internal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  author_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_internal_notes_ticket_created
  ON support_internal_notes(ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS support_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  queue_key varchar(48) NOT NULL REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  assigned_to_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason varchar(500) NOT NULL CHECK (length(btrim(reason)) > 0),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  unassigned_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_support_assignments_active_ticket
  ON support_assignments(ticket_id) WHERE unassigned_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_support_assignments_assignee_created
  ON support_assignments(assigned_to_user_id, assigned_at DESC);

CREATE TABLE IF NOT EXISTS support_chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL UNIQUE REFERENCES support_tickets(id) ON DELETE RESTRICT,
  requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  queue_key varchar(48) NOT NULL REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'waiting_for_staff'
    CHECK (status IN ('waiting_for_staff', 'active', 'converted', 'ended')),
  next_message_sequence bigint NOT NULL DEFAULT 1 CHECK (next_message_sequence > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_support_chat_sessions_queue_status
  ON support_chat_sessions(queue_key, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS support_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES support_chat_sessions(id) ON DELETE RESTRICT,
  sequence bigint NOT NULL CHECK (sequence > 0),
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_kind varchar(16) NOT NULL CHECK (sender_kind IN ('requester', 'staff')),
  client_message_id varchar(128) NOT NULL CHECK (client_message_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, sequence),
  UNIQUE (session_id, sender_user_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_support_chat_messages_history
  ON support_chat_messages(session_id, sequence);

CREATE TABLE IF NOT EXISTS support_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  storage_key varchar(256) NOT NULL UNIQUE,
  detected_mime varchar(128) NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  scan_status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (scan_status IN ('pending', 'clean', 'quarantined')),
  scanned_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (scan_status <> 'clean' OR scanned_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_support_attachments_ticket_created
  ON support_attachments(ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS support_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tag_key varchar(48) NOT NULL UNIQUE,
  label varchar(96) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_ticket_tags (
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  tag_id uuid NOT NULL REFERENCES support_tags(id) ON DELETE RESTRICT,
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticket_id, tag_id)
);

CREATE TABLE IF NOT EXISTS support_sla_policies (
  queue_key varchar(48) PRIMARY KEY REFERENCES support_queues(queue_key) ON DELETE RESTRICT,
  first_response_minutes integer CHECK (first_response_minutes > 0),
  resolution_minutes integer CHECK (resolution_minutes > 0),
  is_active boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_audit_events (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ticket_id uuid REFERENCES support_tickets(id) ON DELETE SET NULL,
  queue_key varchar(48) REFERENCES support_queues(queue_key) ON DELETE SET NULL,
  action varchar(64) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_audit_events_ticket_created
  ON support_audit_events(ticket_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_audit_events_actor_created
  ON support_audit_events(actor_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_support_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $support_history$
BEGIN
  RAISE EXCEPTION 'support history records are append-only';
END;
$support_history$;

DROP TRIGGER IF EXISTS trg_support_ticket_messages_append_only ON support_ticket_messages;
CREATE TRIGGER trg_support_ticket_messages_append_only
BEFORE UPDATE OR DELETE ON support_ticket_messages
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_internal_notes_append_only ON support_internal_notes;
CREATE TRIGGER trg_support_internal_notes_append_only
BEFORE UPDATE OR DELETE ON support_internal_notes
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_chat_messages_append_only ON support_chat_messages;
CREATE TRIGGER trg_support_chat_messages_append_only
BEFORE UPDATE OR DELETE ON support_chat_messages
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

DROP TRIGGER IF EXISTS trg_support_audit_events_append_only ON support_audit_events;
CREATE TRIGGER trg_support_audit_events_append_only
BEFORE UPDATE OR DELETE ON support_audit_events
FOR EACH ROW EXECUTE FUNCTION prevent_support_history_mutation();

COMMENT ON TABLE support_tickets IS
  'Customer support tickets; user and acquisition-manager queues are separated and scoped by requester ownership.';
COMMENT ON TABLE support_internal_notes IS
  'Staff-only notes stored separately from customer-visible messages and serializers.';
COMMENT ON TABLE support_chat_sessions IS
  'Persistent support chat sessions linked to one ticket; independent from user-to-user messaging.';
COMMENT ON TABLE support_attachments IS
  'Attachment metadata only; upload stays disabled until secure storage and malware scanning are configured.';
COMMENT ON TABLE support_sla_policies IS
  'No response-time promises are active until the owner approves SLA targets.';
