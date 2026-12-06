-- Preserve one immutable first-touch acquisition attribution per account.
-- Existing attribution history is retained; the earliest valid referral becomes canonical.
CREATE TABLE IF NOT EXISTS user_acquisition_attribution (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  attribution_id uuid NOT NULL UNIQUE REFERENCES acquisition_attributions(id) ON DELETE RESTRICT,
  acquisition_link_id uuid NOT NULL REFERENCES acquisition_links(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO user_acquisition_attribution (user_id, attribution_id, acquisition_link_id, created_at)
SELECT DISTINCT ON (aa.user_id) aa.user_id, aa.id, aa.acquisition_link_id, aa.attributed_at
FROM acquisition_attributions aa
ORDER BY aa.user_id, aa.attributed_at ASC, aa.id ASC
ON CONFLICT (user_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_user_acquisition_attribution_link
  ON user_acquisition_attribution (acquisition_link_id, created_at DESC);

-- A manager has one active dedicated link at a time; disabled historical links remain preserved.
CREATE UNIQUE INDEX IF NOT EXISTS uq_acquisition_links_one_active_per_manager
  ON acquisition_links (manager_user_id) WHERE disabled_at IS NULL;

CREATE OR REPLACE FUNCTION prevent_user_acquisition_attribution_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'canonical acquisition attribution is immutable; use an audited correction workflow';
END;
$$;

DROP TRIGGER IF EXISTS trg_user_acquisition_attribution_immutable ON user_acquisition_attribution;
CREATE TRIGGER trg_user_acquisition_attribution_immutable
  BEFORE UPDATE OR DELETE ON user_acquisition_attribution
  FOR EACH ROW EXECUTE FUNCTION prevent_user_acquisition_attribution_mutation();

COMMENT ON TABLE user_acquisition_attribution IS
  'One canonical first-touch referral assignment per user. Historical attribution rows remain in acquisition_attributions; ordinary flows cannot reassign a user to another link.';
