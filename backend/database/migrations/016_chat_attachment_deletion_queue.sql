-- Retryable, version-aware physical deletion for expired chat attachments.
ALTER TABLE chat_attachments
  ADD COLUMN IF NOT EXISTS deletion_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS deletion_attempts integer NOT NULL DEFAULT 0 CHECK (deletion_attempts >= 0),
  ADD COLUMN IF NOT EXISTS next_delete_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_delete_error varchar(500);

CREATE INDEX IF NOT EXISTS idx_chat_attachments_due_deletion
  ON chat_attachments(expires_at, next_delete_at)
  WHERE expires_at IS NOT NULL AND expired_at IS NULL;

COMMENT ON COLUMN chat_attachments.expired_at IS
  'Set only after the exact object version has been deleted or confirmed absent from private object storage.';
