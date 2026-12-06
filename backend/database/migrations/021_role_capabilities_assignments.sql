-- Additive RBAC foundation. Sensitive roles are never auto-assigned.
-- Existing and future users receive only the non-privileged "member" role.

CREATE TABLE IF NOT EXISTS app_roles (
  role_key varchar(64) PRIMARY KEY,
  display_name varchar(120) NOT NULL,
  is_system boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (role_key ~ '^[a-z][a-z0-9_]{1,63}$')
);

INSERT INTO app_roles (role_key, display_name)
VALUES
  ('member', 'Member'),
  ('owner', 'Owner'),
  ('finance_manager', 'Finance Manager'),
  ('acquisition_manager', 'Acquisition Manager')
ON CONFLICT (role_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS role_capabilities (
  role_key varchar(64) NOT NULL REFERENCES app_roles(role_key) ON DELETE RESTRICT,
  capability_key varchar(120) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_key, capability_key),
  CHECK (capability_key ~ '^[a-z][a-z0-9_.]{1,119}$')
);

-- The owner is the only role that can assign roles or manage financial policy.
-- The finance manager is read/report-only: no price, refund, payout or bank actions.
-- Acquisition managers can access only self-scoped finance resources.
INSERT INTO role_capabilities (role_key, capability_key)
VALUES
  ('owner', 'access.roles.assign'),
  ('owner', 'finance.dashboard.read_all'),
  ('owner', 'finance.transactions.read_all'),
  ('owner', 'finance.ledger.read_all'),
  ('owner', 'finance.invoices.read_all'),
  ('owner', 'finance.invoices.issue'),
  ('owner', 'finance.reconciliation.read_all'),
  ('owner', 'finance.reports.generate_all'),
  ('owner', 'finance.reports.export_all'),
  ('owner', 'finance.policy.manage'),
  ('owner', 'growth.acquisition_links.manage'),
  ('finance_manager', 'finance.dashboard.read_all'),
  ('finance_manager', 'finance.transactions.read_all'),
  ('finance_manager', 'finance.ledger.read_all'),
  ('finance_manager', 'finance.invoices.read_all'),
  ('finance_manager', 'finance.reconciliation.read_all'),
  ('finance_manager', 'finance.reports.generate_all'),
  ('finance_manager', 'finance.reports.export_all'),
  ('acquisition_manager', 'finance.dashboard.read_self'),
  ('acquisition_manager', 'finance.ledger.read_self'),
  ('acquisition_manager', 'finance.invoices.read_self'),
  ('acquisition_manager', 'finance.reports.export_self')
ON CONFLICT (role_key, capability_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_key varchar(64) NOT NULL REFERENCES app_roles(role_key) ON DELETE RESTRICT,
  assigned_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  assignment_reason varchar(240),
  CHECK (revoked_at IS NULL OR revoked_at >= assigned_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_role_assignments_active
  ON user_role_assignments (user_id, role_key)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_role_assignments_user_active
  ON user_role_assignments (user_id, assigned_at DESC)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_role_assignments_role_active
  ON user_role_assignments (role_key, assigned_at DESC)
  WHERE revoked_at IS NULL;

-- Backfill only the harmless member role; do not guess or promote an owner account.
INSERT INTO user_role_assignments (user_id, role_key, assignment_reason)
SELECT u.id, 'member', 'default member role during RBAC rollout'
FROM users u
WHERE NOT EXISTS (
  SELECT 1
  FROM user_role_assignments ura
  WHERE ura.user_id = u.id
    AND ura.role_key = 'member'
    AND ura.revoked_at IS NULL
)
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION assign_default_member_role()
RETURNS trigger
LANGUAGE plpgsql
AS $role$
BEGIN
  INSERT INTO user_role_assignments (user_id, role_key, assignment_reason)
  VALUES (NEW.id, 'member', 'default member role on account creation')
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$role$;

DROP TRIGGER IF EXISTS trg_users_assign_default_member_role ON users;
CREATE TRIGGER trg_users_assign_default_member_role
  AFTER INSERT ON users
  FOR EACH ROW EXECUTE FUNCTION assign_default_member_role();

-- Role assignments are append-only except for one-way revocation.
CREATE OR REPLACE FUNCTION enforce_role_assignment_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $role$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'role assignments cannot be deleted; revoke them instead';
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.role_key IS DISTINCT FROM OLD.role_key
     OR NEW.assigned_by_user_id IS DISTINCT FROM OLD.assigned_by_user_id
     OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
     OR NEW.assignment_reason IS DISTINCT FROM OLD.assignment_reason
     OR OLD.revoked_at IS NOT NULL
     OR NEW.revoked_at IS NULL THEN
    RAISE EXCEPTION 'role assignment is immutable; only one-way revocation is permitted';
  END IF;

  RETURN NEW;
END;
$role$;

DROP TRIGGER IF EXISTS trg_user_role_assignments_immutable ON user_role_assignments;
CREATE TRIGGER trg_user_role_assignments_immutable
  BEFORE UPDATE OR DELETE ON user_role_assignments
  FOR EACH ROW EXECUTE FUNCTION enforce_role_assignment_immutability();

COMMENT ON TABLE role_capabilities IS
  'Explicit role-to-capability grants. Financial write/payout capabilities are intentionally not granted to finance_manager or acquisition_manager.';
COMMENT ON TABLE user_role_assignments IS
  'Auditable role assignments. Privileged roles require explicit owner-approved assignment; migration only assigns member to existing users.';

CREATE OR REPLACE FUNCTION audit_role_assignment_change()
RETURNS trigger
LANGUAGE plpgsql
AS $role$
BEGIN
  INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata)
  VALUES (
    NEW.assigned_by_user_id,
    CASE WHEN TG_OP = 'INSERT' THEN 'rbac.role.assigned' ELSE 'rbac.role.revoked' END,
    'user_role_assignment',
    NEW.id::text,
    jsonb_build_object(
      'userId', NEW.user_id,
      'roleKey', NEW.role_key,
      'assignmentReason', NEW.assignment_reason,
      'revokedAt', NEW.revoked_at
    )
  );
  RETURN NEW;
END;
$role$;

DROP TRIGGER IF EXISTS trg_user_role_assignments_audit ON user_role_assignments;
CREATE TRIGGER trg_user_role_assignments_audit
  AFTER INSERT OR UPDATE ON user_role_assignments
  FOR EACH ROW EXECUTE FUNCTION audit_role_assignment_change();
