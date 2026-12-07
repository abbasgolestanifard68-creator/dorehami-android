-- Appeals against confirmed message-moderation decisions.
ALTER TABLE user_message_restrictions
  ADD COLUMN IF NOT EXISTS source_report_id uuid
  REFERENCES message_moderation_reports(id) ON DELETE RESTRICT;

-- Recover the originating report for restrictions created by migration 028's
-- three-confirmed-violations workflow before this explicit relation existed.
UPDATE user_message_restrictions
SET source_report_id = substring(reason FROM 'report ([0-9a-fA-F-]{36})$')::uuid
WHERE source_report_id IS NULL
  AND reason ~* 'report [0-9a-f-]{36}$';

CREATE INDEX IF NOT EXISTS idx_user_message_restrictions_source_report
  ON user_message_restrictions (source_report_id)
  WHERE source_report_id IS NOT NULL;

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
    IF NEW.source_report_id IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM message_moderation_reports r
      WHERE r.id = NEW.source_report_id
        AND r.target_user_id = NEW.user_id
        AND r.status = 'confirmed'
    ) THEN
      RAISE EXCEPTION 'restriction source report must be a confirmed report for the restricted account';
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
     OR NEW.source_report_id IS DISTINCT FROM OLD.source_report_id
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

INSERT INTO role_capabilities (role_key, capability_key)
VALUES
  ('owner', 'moderation.appeals.read'),
  ('owner', 'moderation.appeals.decide'),
  ('moderator', 'moderation.appeals.read'),
  ('moderator', 'moderation.appeals.decide')
ON CONFLICT (role_key, capability_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS message_moderation_appeals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL UNIQUE
    REFERENCES message_moderation_reports(id) ON DELETE RESTRICT,
  appellant_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  appeal_reason varchar(1000) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'upheld', 'overturned')),
  decided_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  decision_reason varchar(240),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(btrim(appeal_reason)) BETWEEN 10 AND 1000),
  CHECK (
    (status = 'pending' AND decided_by_user_id IS NULL AND decision_reason IS NULL AND decided_at IS NULL)
    OR
    (status IN ('upheld', 'overturned') AND decided_by_user_id IS NOT NULL
      AND decision_reason IS NOT NULL AND length(btrim(decision_reason)) BETWEEN 5 AND 240
      AND decided_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_message_moderation_appeals_queue
  ON message_moderation_appeals (status, created_at ASC);

CREATE OR REPLACE FUNCTION enforce_message_moderation_appeal()
RETURNS trigger
LANGUAGE plpgsql
AS $appeal$
DECLARE
  original_decider uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending'
       OR NEW.decided_by_user_id IS NOT NULL
       OR NEW.decision_reason IS NOT NULL
       OR NEW.decided_at IS NOT NULL
       OR NOT EXISTS (
         SELECT 1
         FROM message_moderation_reports r
         WHERE r.id = NEW.report_id
           AND r.target_user_id = NEW.appellant_user_id
           AND r.status = 'confirmed'
       ) THEN
      RAISE EXCEPTION 'only the target of a confirmed report may submit one appeal';
    END IF;
    RETURN NEW;
  END IF;

  SELECT decided_by_user_id
    INTO original_decider
    FROM message_moderation_reports
    WHERE id = OLD.report_id;

  IF OLD.status <> 'pending'
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.report_id IS DISTINCT FROM OLD.report_id
     OR NEW.appellant_user_id IS DISTINCT FROM OLD.appellant_user_id
     OR NEW.appeal_reason IS DISTINCT FROM OLD.appeal_reason
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.status NOT IN ('upheld', 'overturned')
     OR NEW.decided_by_user_id IS NULL
     OR NEW.decided_by_user_id = original_decider
     OR NEW.decision_reason IS NULL
     OR length(btrim(NEW.decision_reason)) NOT BETWEEN 5 AND 240
     OR NEW.decided_at IS NULL THEN
    RAISE EXCEPTION 'appeal decisions require an independent reviewer and a reason';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM user_role_assignments ura
    WHERE ura.user_id = NEW.decided_by_user_id
      AND ura.role_key IN ('owner', 'moderator')
      AND ura.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'appeal decisions require an active owner or moderator';
  END IF;

  RETURN NEW;
END;
$appeal$;

DROP TRIGGER IF EXISTS trg_message_moderation_appeal ON message_moderation_appeals;
CREATE TRIGGER trg_message_moderation_appeal
  BEFORE INSERT OR UPDATE ON message_moderation_appeals
  FOR EACH ROW EXECUTE FUNCTION enforce_message_moderation_appeal();

CREATE OR REPLACE FUNCTION audit_message_moderation_appeal()
RETURNS trigger
LANGUAGE plpgsql
AS $appeal$
BEGIN
  INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata)
  VALUES (
    CASE WHEN TG_OP = 'INSERT' THEN NEW.appellant_user_id ELSE NEW.decided_by_user_id END,
    CASE WHEN TG_OP = 'INSERT' THEN 'moderation.appeal.submitted' ELSE 'moderation.appeal.decided' END,
    'message_moderation_appeal',
    NEW.id::text,
    jsonb_build_object(
      'reportId', NEW.report_id,
      'appellantUserId', NEW.appellant_user_id,
      'status', NEW.status,
      'decisionReason', NEW.decision_reason
    )
  );
  RETURN NEW;
END;
$appeal$;

DROP TRIGGER IF EXISTS trg_message_moderation_appeal_audit ON message_moderation_appeals;
CREATE TRIGGER trg_message_moderation_appeal_audit
  AFTER INSERT OR UPDATE ON message_moderation_appeals
  FOR EACH ROW EXECUTE FUNCTION audit_message_moderation_appeal();

COMMENT ON TABLE message_moderation_appeals IS
  'One appeal per confirmed report, submitted only by the reported account. Decisions are immutable and must be made by an active owner/moderator other than the original decision maker. Overturned reports no longer count toward the three-confirmed-violation threshold.';
