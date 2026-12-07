-- User-submitted message reports and immutable moderator decisions.
CREATE TABLE IF NOT EXISTS message_moderation_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  target_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE RESTRICT,
  reason_key varchar(48) NOT NULL,
  details varchar(1000),
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'rejected')),
  decided_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  decision_reason varchar(240),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (reporter_user_id <> target_user_id),
  CHECK (reason_key ~ '^[a-z][a-z0-9_]{1,47}$'),
  CHECK (details IS NULL OR length(btrim(details)) BETWEEN 1 AND 1000),
  CHECK (
    (status = 'pending' AND decided_by_user_id IS NULL AND decision_reason IS NULL AND decided_at IS NULL)
    OR
    (status IN ('confirmed', 'rejected') AND decided_by_user_id IS NOT NULL
      AND decision_reason IS NOT NULL AND length(btrim(decision_reason)) BETWEEN 5 AND 240
      AND decided_at IS NOT NULL)
  ),
  UNIQUE (reporter_user_id, message_id)
);

CREATE INDEX IF NOT EXISTS idx_message_moderation_reports_queue
  ON message_moderation_reports (status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_message_moderation_reports_target_confirmed
  ON message_moderation_reports (target_user_id, message_id)
  WHERE status = 'confirmed';

CREATE OR REPLACE FUNCTION enforce_message_moderation_report_decision()
RETURNS trigger
LANGUAGE plpgsql
AS $report$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending'
       OR NEW.decided_by_user_id IS NOT NULL
       OR NEW.decision_reason IS NOT NULL
       OR NEW.decided_at IS NOT NULL THEN
      RAISE EXCEPTION 'new moderation reports must begin pending';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'pending'
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.reporter_user_id IS DISTINCT FROM OLD.reporter_user_id
     OR NEW.target_user_id IS DISTINCT FROM OLD.target_user_id
     OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR NEW.message_id IS DISTINCT FROM OLD.message_id
     OR NEW.reason_key IS DISTINCT FROM OLD.reason_key
     OR NEW.details IS DISTINCT FROM OLD.details
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.status NOT IN ('confirmed', 'rejected')
     OR NEW.decided_by_user_id IS NULL
     OR NEW.decision_reason IS NULL
     OR length(btrim(NEW.decision_reason)) NOT BETWEEN 5 AND 240
     OR NEW.decided_at IS NULL THEN
    RAISE EXCEPTION 'moderation report decisions are one-way and require a reason';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM user_role_assignments ura
    WHERE ura.user_id = NEW.decided_by_user_id
      AND ura.role_key IN ('owner', 'moderator')
      AND ura.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'moderation decisions require an active owner or moderator actor';
  END IF;

  RETURN NEW;
END;
$report$;

DROP TRIGGER IF EXISTS trg_message_moderation_report_decision ON message_moderation_reports;
CREATE TRIGGER trg_message_moderation_report_decision
  BEFORE INSERT OR UPDATE ON message_moderation_reports
  FOR EACH ROW EXECUTE FUNCTION enforce_message_moderation_report_decision();

CREATE OR REPLACE FUNCTION audit_message_moderation_report_change()
RETURNS trigger
LANGUAGE plpgsql
AS $report$
BEGIN
  INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata)
  VALUES (
    CASE WHEN TG_OP = 'INSERT' THEN NEW.reporter_user_id ELSE NEW.decided_by_user_id END,
    CASE WHEN TG_OP = 'INSERT' THEN 'moderation.report.submitted' ELSE 'moderation.report.decided' END,
    'message_moderation_report',
    NEW.id::text,
    jsonb_build_object(
      'reporterUserId', NEW.reporter_user_id,
      'targetUserId', NEW.target_user_id,
      'conversationId', NEW.conversation_id,
      'messageId', NEW.message_id,
      'reasonKey', NEW.reason_key,
      'status', NEW.status,
      'decisionReason', NEW.decision_reason
    )
  );
  RETURN NEW;
END;
$report$;

DROP TRIGGER IF EXISTS trg_message_moderation_report_audit ON message_moderation_reports;
CREATE TRIGGER trg_message_moderation_report_audit
  AFTER INSERT OR UPDATE ON message_moderation_reports
  FOR EACH ROW EXECUTE FUNCTION audit_message_moderation_report_change();

COMMENT ON TABLE message_moderation_reports IS
  'One report per reporter and message. Only a distinct message with a confirmed decision counts as a confirmed violation; submission alone never restricts an account.';
