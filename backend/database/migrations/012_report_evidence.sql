-- Private report evidence metadata. Object bytes remain in a private S3-compatible quarantine bucket.
CREATE TABLE IF NOT EXISTS report_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES user_reports(id) ON DELETE RESTRICT,
  uploader_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  object_key varchar(512) NOT NULL UNIQUE,
  content_type varchar(100) NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
  expected_size_bytes bigint NOT NULL CHECK (expected_size_bytes BETWEEN 1 AND 10485760),
  status varchar(20) NOT NULL DEFAULT 'upload_pending' CHECK (status IN ('upload_pending','pending_scan','clean','rejected','expired')),
  expires_at timestamptz NOT NULL,
  uploaded_at timestamptz,
  scanned_at timestamptz,
  scan_result varchar(32),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status <> 'clean') OR (scanned_at IS NOT NULL AND scan_result='clean'))
);
CREATE INDEX IF NOT EXISTS idx_report_evidence_report ON report_evidence(report_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_report_evidence_scan_queue ON report_evidence(status,created_at);
COMMENT ON TABLE report_evidence IS 'Evidence metadata only. Objects are private and quarantined until an external malware scanner marks them clean.';
