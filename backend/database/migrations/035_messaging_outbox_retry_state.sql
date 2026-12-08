-- Retry scheduling and bounded dead-letter state for the transactional messaging outbox.
ALTER TABLE messaging_outbox
  ADD COLUMN IF NOT EXISTS available_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS dead_lettered_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_messaging_outbox_ready
  ON messaging_outbox (available_at, created_at, id)
  WHERE published_at IS NULL AND dead_lettered_at IS NULL;

COMMENT ON COLUMN messaging_outbox.available_at IS
  'Earliest retry/claim time. Kept separate from locked_until so an unlocked row can back off.';
COMMENT ON COLUMN messaging_outbox.dead_lettered_at IS
  'Set after bounded publish attempts; dead-letter rows are retained for audit and manual recovery.';
