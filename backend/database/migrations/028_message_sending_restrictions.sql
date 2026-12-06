-- Server-enforced temporary messaging restrictions. Additive only.
INSERT INTO app_roles (role_key, display_name)
VALUES ('moderator', 'Moderator')
ON CONFLICT (role_key) DO NOTHING;

INSERT INTO role_capabilities (role_key, capability_key)
VALUES
  ('owner', 'moderation.reports.read'),
  ('owner', 'moderation.reports.decide'),
  ('owner', 'moderation.restrictions.manage'),
  ('moderator', 'moderation.reports.read'),
  ('moderator', 'moderation.reports.decide'),
  ('moderator', 'moderation.restrictions.manage')
ON CONFLICT (role_key, capability_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_message_restrictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason varchar(240) NOT NULL,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  lifted_at timestamptz,
  lifted_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  lift_reason varchar(240),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(btrim(reason)) BETWEEN 5 AND 240),
  CHECK (ends_at > starts_at),
  CHECK (
    (lifted_at IS NULL AND lifted_by_user_id IS NULL AND lift_reason IS NULL)
    OR
    (lifted_at IS NOT NULL AND lifted_by_user_id IS NOT NULL
      AND lift_reason IS NOT NULL AND length(btrim(lift_reason)) BETWEEN 5 AND 240)
  )
);

CREATE INDEX IF NOT EXISTS idx_user_message_restrictions_active
  ON user_message_restrictions (user_id, starts_at, ends_at)
  WHERE lifted_at IS NULL;

CREATE OR REPLACE FUNCTION enforce_message_restriction_authority()
RETURNS trigger
LANGUAGE plpgsql
AS $restriction$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM id FROM users WHERE id = NEW.user_id FOR UPDATE;
    IF NEW.created_by_user_id = NEW.user_id OR NOT EXISTS (
      SELECT 1
      FROM user_role_assignments ura
      WHERE ura.user_id = NEW.created_by_user_id
        AND ura.role_key IN ('owner', 'moderator')
        AND ura.revoked_at IS NULL
    ) THEN
      RAISE EXCEPTION 'message restriction requires an active owner or moderator actor';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.lifted_at IS NOT NULL THEN
    RAISE EXCEPTION 'message restriction has already been lifted';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.starts_at IS DISTINCT FROM OLD.starts_at
     OR NEW.ends_at IS DISTINCT FROM OLD.ends_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.lifted_at IS NULL
     OR NEW.lifted_by_user_id IS NULL
     OR NEW.lift_reason IS NULL
     OR length(btrim(NEW.lift_reason)) NOT BETWEEN 5 AND 240 THEN
    RAISE EXCEPTION 'message restriction is immutable; only a reasoned lift is permitted';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM user_role_assignments ura
    WHERE ura.user_id = NEW.lifted_by_user_id
      AND ura.role_key IN ('owner', 'moderator')
      AND ura.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'lifting a message restriction requires an active owner or moderator actor';
  END IF;

  RETURN NEW;
END;
$restriction$;

DROP TRIGGER IF EXISTS trg_message_restriction_authority ON user_message_restrictions;
CREATE TRIGGER trg_message_restriction_authority
  BEFORE INSERT OR UPDATE ON user_message_restrictions
  FOR EACH ROW EXECUTE FUNCTION enforce_message_restriction_authority();

CREATE OR REPLACE FUNCTION audit_message_restriction_change()
RETURNS trigger
LANGUAGE plpgsql
AS $restriction$
BEGIN
  INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata)
  VALUES (
    CASE WHEN TG_OP = 'INSERT' THEN NEW.created_by_user_id ELSE NEW.lifted_by_user_id END,
    CASE WHEN TG_OP = 'INSERT' THEN 'moderation.message_restriction.created' ELSE 'moderation.message_restriction.lifted' END,
    'user_message_restriction',
    NEW.id::text,
    jsonb_build_object(
      'userId', NEW.user_id,
      'reason', NEW.reason,
      'startsAt', NEW.starts_at,
      'endsAt', NEW.ends_at,
      'liftedAt', NEW.lifted_at,
      'liftReason', NEW.lift_reason
    )
  );
  RETURN NEW;
END;
$restriction$;

DROP TRIGGER IF EXISTS trg_message_restriction_audit ON user_message_restrictions;
CREATE TRIGGER trg_message_restriction_audit
  AFTER INSERT OR UPDATE ON user_message_restrictions
  FOR EACH ROW EXECUTE FUNCTION audit_message_restriction_change();

COMMENT ON TABLE user_message_restrictions IS
  'Auditable, time-bounded restrictions on sending messages. Only active owner/moderator assignments may create or lift restrictions. A separate moderation decision workflow must create these records after confirmed violations.';
