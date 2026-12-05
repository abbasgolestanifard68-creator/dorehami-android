-- Pin the exact object version that was verified and scanned.
-- Production evidence buckets must have versioning enabled.
ALTER TABLE report_evidence
  ADD COLUMN IF NOT EXISTS object_version_id varchar(256);
CREATE INDEX IF NOT EXISTS idx_report_evidence_object_version
  ON report_evidence(object_key,object_version_id);
