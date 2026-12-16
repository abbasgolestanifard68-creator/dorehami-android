-- Malware scan lifecycle for quarantined report evidence.
ALTER TABLE report_evidence DROP CONSTRAINT IF EXISTS report_evidence_status_check;
ALTER TABLE report_evidence ADD CONSTRAINT report_evidence_status_check
  CHECK (status IN ('upload_pending','pending_scan','scanning','clean','rejected','expired'));
ALTER TABLE report_evidence
  ADD COLUMN IF NOT EXISTS scan_attempts integer NOT NULL DEFAULT 0 CHECK (scan_attempts>=0),
  ADD COLUMN IF NOT EXISTS next_scan_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS scanning_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_scan_error varchar(500);
CREATE INDEX IF NOT EXISTS idx_report_evidence_scan_claim
  ON report_evidence(status,next_scan_at,created_at);
