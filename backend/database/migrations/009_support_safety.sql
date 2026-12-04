-- Support, abuse reporting, moderation decisions and temporary sending restrictions.
-- Staff access is explicit and provisioned by an owner through a controlled database operation.
CREATE TABLE IF NOT EXISTS support_staff (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  role varchar(24) NOT NULL CHECK (role IN ('support_agent','moderator','owner')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  subject varchar(120) NOT NULL,
  category varchar(32) NOT NULL CHECK (category IN ('account','technical','privacy','billing','safety','other')),
  status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting_user','resolved','closed')),
  priority varchar(12) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user_updated ON support_tickets(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_queue ON support_tickets(status, priority, created_at);

CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  author_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  author_role varchar(16) NOT NULL CHECK (author_role IN ('user','staff')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket_time ON support_ticket_messages(ticket_id, created_at);

CREATE TABLE IF NOT EXISTS user_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reported_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  category varchar(32) NOT NULL CHECK (category IN ('harassment','threats','insults','impersonation','inappropriate_content','spam','other')),
  description text NOT NULL CHECK (char_length(description) BETWEEN 10 AND 3000),
  evidence_reference varchar(500),
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','under_review','confirmed','dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  CHECK (reporter_user_id <> reported_user_id)
);
CREATE INDEX IF NOT EXISTS idx_user_reports_queue ON user_reports(status, created_at);
CREATE INDEX IF NOT EXISTS idx_user_reports_target ON user_reports(reported_user_id, status);

CREATE TABLE IF NOT EXISTS moderation_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL UNIQUE REFERENCES user_reports(id) ON DELETE RESTRICT,
  moderator_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  outcome varchar(16) NOT NULL CHECK (outcome IN ('confirmed','dismissed')),
  reason varchar(2000) NOT NULL,
  confirmed_violation_count integer NOT NULL DEFAULT 0,
  restriction_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_safety_restrictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  source_report_id uuid REFERENCES user_reports(id) ON DELETE RESTRICT,
  restriction_type varchar(32) NOT NULL CHECK (restriction_type IN ('sending_messages')),
  reason varchar(500) NOT NULL,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  imposed_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_user_restrictions_active ON user_safety_restrictions(user_id, restriction_type, ends_at);

CREATE TABLE IF NOT EXISTS moderation_appeals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_id uuid NOT NULL REFERENCES moderation_decisions(id) ON DELETE RESTRICT,
  appellant_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  explanation varchar(3000) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','upheld','overturned')),
  reviewed_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  review_reason varchar(2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  UNIQUE(decision_id, appellant_user_id)
);
CREATE INDEX IF NOT EXISTS idx_moderation_appeals_queue ON moderation_appeals(status, created_at);

COMMENT ON TABLE user_reports IS 'A user-submitted report is not a finding of wrongdoing; no penalty occurs before staff review.';
COMMENT ON TABLE moderation_decisions IS 'Only confirmed staff decisions count toward the three-confirmed-violation policy.';
