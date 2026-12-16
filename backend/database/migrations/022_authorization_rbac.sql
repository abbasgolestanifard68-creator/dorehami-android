-- Server-side deny-by-default RBAC foundation. Additive only.
CREATE TABLE IF NOT EXISTS access_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_key varchar(64) NOT NULL UNIQUE,
  display_name varchar(128) NOT NULL,
  is_system boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (role_key ~ '^[a-z][a-z0-9_]{1,63}$')
);

CREATE TABLE IF NOT EXISTS access_capabilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  capability_key varchar(96) NOT NULL UNIQUE,
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (capability_key ~ '^[a-z][a-z0-9_.]{1,95}$')
);

CREATE TABLE IF NOT EXISTS access_role_capabilities (
  role_id uuid NOT NULL REFERENCES access_roles(id) ON DELETE CASCADE,
  capability_id uuid NOT NULL REFERENCES access_capabilities(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, capability_id)
);

CREATE TABLE IF NOT EXISTS user_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES access_roles(id) ON DELETE RESTRICT,
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason varchar(500) NOT NULL CHECK (length(btrim(reason)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  CHECK (expires_at IS NULL OR expires_at > created_at),
  CHECK ((revoked_at IS NULL AND revoked_by_user_id IS NULL) OR
         (revoked_at IS NOT NULL AND revoked_by_user_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_role_assignments_permanent
  ON user_role_assignments(user_id, role_id)
  WHERE revoked_at IS NULL AND expires_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_user_role_assignments_user_active
  ON user_role_assignments(user_id, role_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS staff_queue_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  queue_key varchar(48) NOT NULL
    CHECK (queue_key IN ('user_support', 'acquisition_support', 'finance', 'technical')),
  assigned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason varchar(500) NOT NULL CHECK (length(btrim(reason)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  CHECK (expires_at IS NULL OR expires_at > created_at),
  CHECK ((revoked_at IS NULL AND revoked_by_user_id IS NULL) OR
         (revoked_at IS NOT NULL AND revoked_by_user_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_queue_assignments_permanent
  ON staff_queue_assignments(staff_user_id, queue_key)
  WHERE revoked_at IS NULL AND expires_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_staff_queue_assignments_queue_active
  ON staff_queue_assignments(queue_key, staff_user_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS role_assignment_events (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_key varchar(64) NOT NULL,
  action varchar(16) NOT NULL CHECK (action IN ('granted', 'revoked')),
  reason varchar(500) NOT NULL CHECK (length(btrim(reason)) > 0),
  assignment_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_role_assignment_events_subject_created
  ON role_assignment_events(subject_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_role_assignment_events_actor_created
  ON role_assignment_events(actor_user_id, created_at DESC);

INSERT INTO access_roles(role_key, display_name) VALUES
  ('owner', 'مالک'),
  ('finance', 'مالی'),
  ('technical_admin', 'مدیر فنی'),
  ('acquisition_manager', 'مدیر جذب'),
  ('user_support', 'پشتیبانی کاربران'),
  ('acquisition_support', 'پشتیبانی مدیران جذب'),
  ('moderator', 'ناظر محتوا')
ON CONFLICT (role_key) DO NOTHING;

INSERT INTO access_capabilities(capability_key, description) VALUES
  ('access.roles.manage', 'Grant and revoke privileged role assignments'),
  ('audit.read.all', 'Read all security and business audit events'),
  ('system.health.read', 'Read technical service health'),
  ('system.audit.read_technical', 'Read technical audit events without financial or private content'),
  ('subscription.plan.manage', 'Create and change subscription plans and prices'),
  ('subscription.report.read', 'Read subscription reports'),
  ('subscription.refund.create', 'Create an authorized refund'),
  ('finance.read', 'Read financial ledger and reconciliation reports'),
  ('finance.reconcile', 'Reconcile financial ledger entries'),
  ('acquisition.link.read_own', 'Read own acquisition links'),
  ('acquisition.report.read_own', 'Read own acquisition performance'),
  ('acquisition.manager.read_all', 'Read all acquisition manager records'),
  ('support.user_queue.read', 'Read user-support queue'),
  ('support.user_ticket.manage', 'Manage user-support tickets'),
  ('support.acquisition_queue.read', 'Read acquisition-support queue'),
  ('support.acquisition_ticket.manage', 'Manage acquisition-support tickets'),
  ('support.finance_queue.read', 'Read finance support queue'),
  ('support.finance_ticket.manage', 'Manage finance-support tickets without changing financial ledger data'),
  ('support.ticket.assign', 'Assign tickets within authorized queues'),
  ('support.internal_note.create_user', 'Create internal notes in user-support tickets'),
  ('support.internal_note.create_acquisition', 'Create internal notes in acquisition-support tickets'),
  ('support.internal_note.create_finance', 'Create internal notes in finance-support tickets'),
  ('support.subscription.read_minimal', 'Read minimal subscription status needed for user support'),
  ('support.attachment.read', 'Read authorized support attachments'),
  ('support.attachment.upload', 'Upload authorized support attachments'),
  ('support.live_chat.manage', 'Manage live support chat sessions in assigned queues'),
  ('moderation.report.read', 'Read moderation reports'),
  ('moderation.report.resolve', 'Resolve moderation reports'),
  ('moderation.appeal.review', 'Review moderation appeals'),
  ('moderation.words.manage', 'Manage group moderation terms')
ON CONFLICT (capability_key) DO NOTHING;

-- Owner receives every capability known at migration time; new capability migrations must
-- explicitly add their owner mapping. No user is automatically assigned the owner role.
INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r CROSS JOIN access_capabilities c
WHERE r.role_key = 'owner'
ON CONFLICT DO NOTHING;

INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r
JOIN access_capabilities c ON c.capability_key = ANY(ARRAY[
  'finance.read',
  'finance.reconcile',
  'subscription.report.read',
  'support.finance_queue.read',
  'support.finance_ticket.manage',
  'support.ticket.assign',
  'support.internal_note.create_finance',
  'support.attachment.read',
  'support.attachment.upload',
  'support.live_chat.manage'
]::varchar[])
WHERE r.role_key = 'finance'
ON CONFLICT DO NOTHING;

INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r
JOIN access_capabilities c ON c.capability_key = ANY(ARRAY[
  'system.health.read',
  'system.audit.read_technical'
]::varchar[])
WHERE r.role_key = 'technical_admin'
ON CONFLICT DO NOTHING;

INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r
JOIN access_capabilities c ON c.capability_key = ANY(ARRAY[
  'acquisition.link.read_own',
  'acquisition.report.read_own'
]::varchar[])
WHERE r.role_key = 'acquisition_manager'
ON CONFLICT DO NOTHING;

INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r
JOIN access_capabilities c ON c.capability_key = ANY(ARRAY[
  'support.user_queue.read',
  'support.user_ticket.manage',
  'support.ticket.assign',
  'support.subscription.read_minimal',
  'support.internal_note.create_user',
  'support.attachment.read',
  'support.attachment.upload',
  'support.live_chat.manage'
]::varchar[])
WHERE r.role_key = 'user_support'
ON CONFLICT DO NOTHING;

INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r
JOIN access_capabilities c ON c.capability_key = ANY(ARRAY[
  'support.acquisition_queue.read',
  'support.acquisition_ticket.manage',
  'support.ticket.assign',
  'support.internal_note.create_acquisition',
  'support.attachment.read',
  'support.attachment.upload',
  'support.live_chat.manage'
]::varchar[])
WHERE r.role_key = 'acquisition_support'
ON CONFLICT DO NOTHING;

INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r
JOIN access_capabilities c ON c.capability_key = ANY(ARRAY[
  'moderation.report.read',
  'moderation.report.resolve',
  'moderation.appeal.review',
  'moderation.words.manage'
]::varchar[])
WHERE r.role_key = 'moderator'
ON CONFLICT DO NOTHING;


CREATE TABLE IF NOT EXISTS staff_queue_assignment_events (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  subject_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  queue_key varchar(48) NOT NULL
    CHECK (queue_key IN ('user_support', 'acquisition_support', 'finance', 'technical')),
  action varchar(16) NOT NULL CHECK (action IN ('granted', 'revoked')),
  reason varchar(500) NOT NULL CHECK (length(btrim(reason)) > 0),
  assignment_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_staff_queue_assignment_events_subject_created
  ON staff_queue_assignment_events(subject_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_role_assignment_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $rbac$
BEGIN
  RAISE EXCEPTION 'assignment audit events are append-only';
END;
$rbac$;

DROP TRIGGER IF EXISTS trg_role_assignment_events_append_only ON role_assignment_events;
CREATE TRIGGER trg_role_assignment_events_append_only
BEFORE UPDATE OR DELETE ON role_assignment_events
FOR EACH ROW EXECUTE FUNCTION prevent_role_assignment_event_mutation();

DROP TRIGGER IF EXISTS trg_staff_queue_assignment_events_append_only ON staff_queue_assignment_events;
CREATE TRIGGER trg_staff_queue_assignment_events_append_only
BEFORE UPDATE OR DELETE ON staff_queue_assignment_events
FOR EACH ROW EXECUTE FUNCTION prevent_role_assignment_event_mutation();

COMMENT ON TABLE user_role_assignments IS
  'Privileged roles are assigned only by trusted server-side workflows or audited owner bootstrap; never trust client role claims.';
COMMENT ON TABLE staff_queue_assignments IS
  'Queue assignment is an additional server-side boundary; a role capability alone does not grant access to every ticket.';
COMMENT ON TABLE staff_queue_assignment_events IS
  'Append-only audit history for staff queue grants and revocations.';
COMMENT ON TABLE role_assignment_events IS
  'Append-only audit history for privileged role grants and revocations.';
