-- Add a revocation actor and reason so role revocation is independently auditable.

ALTER TABLE user_role_assignments
  ADD COLUMN IF NOT EXISTS revoked_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS revocation_reason varchar(240);

CREATE OR REPLACE FUNCTION enforce_role_assignment_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $role$
BEGIN
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'role assignment has already been revoked';
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.role_key IS DISTINCT FROM OLD.role_key
     OR NEW.assigned_by_user_id IS DISTINCT FROM OLD.assigned_by_user_id
     OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
     OR NEW.assignment_reason IS DISTINCT FROM OLD.assignment_reason THEN
    RAISE EXCEPTION 'role assignment identity is immutable';
  END IF;

  IF NEW.revoked_at IS NULL
     OR NEW.revoked_by_user_id IS NULL
     OR NEW.revocation_reason IS NULL
     OR BTRIM(NEW.revocation_reason) = '' THEN
    RAISE EXCEPTION 'role revocation requires timestamp, actor and reason';
  END IF;

  IF NEW.revoked_at < OLD.assigned_at THEN
    RAISE EXCEPTION 'role revocation cannot predate assignment';
  END IF;

  RETURN NEW;
END;
$role$;

CREATE OR REPLACE FUNCTION audit_role_assignment_change()
RETURNS trigger
LANGUAGE plpgsql
AS $role$
DECLARE
  audit_actor uuid;
  audit_action varchar(96);
BEGIN
  IF TG_OP = 'INSERT' THEN
    audit_actor := NEW.assigned_by_user_id;
    audit_action := 'rbac.role.assigned';
  ELSE
    audit_actor := NEW.revoked_by_user_id;
    audit_action := 'rbac.role.revoked';
  END IF;

  INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata)
  VALUES (
    audit_actor,
    audit_action,
    'user_role_assignment',
    NEW.id::text,
    jsonb_build_object(
      'userId', NEW.user_id,
      'roleKey', NEW.role_key,
      'assignmentReason', NEW.assignment_reason,
      'revokedAt', NEW.revoked_at,
      'revocationReason', NEW.revocation_reason
    )
  );
  RETURN NEW;
END;
$role$;

COMMENT ON COLUMN user_role_assignments.revoked_by_user_id IS
  'Authenticated actor who revoked the assignment; required for one-way revocation.';
COMMENT ON COLUMN user_role_assignments.revocation_reason IS
  'Required audit reason for one-way role revocation.';
