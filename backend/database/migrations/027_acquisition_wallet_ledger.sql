-- Acquisition attribution, immutable commission ledger and manager withdrawals.
-- Additive only. This migration does not enable real payouts or select a bank provider.

CREATE TABLE IF NOT EXISTS acquisition_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manager_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  code varchar(32) NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9_-]{6,32}$'),
  label varchar(80),
  status varchar(12) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'revoked')),
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_acquisition_links_manager_created
  ON acquisition_links(manager_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS referral_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referred_user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  acquisition_link_id uuid NOT NULL REFERENCES acquisition_links(id) ON DELETE RESTRICT,
  manager_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  attributed_at timestamptz NOT NULL DEFAULT now(),
  attribution_source varchar(24) NOT NULL DEFAULT 'signup'
    CHECK (attribution_source IN ('signup', 'owner_assignment')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_referral_attributions_manager_created
  ON referral_attributions(manager_user_id, attributed_at DESC);

ALTER TABLE subscription_orders
  ADD COLUMN IF NOT EXISTS referral_link_id uuid REFERENCES acquisition_links(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS referral_manager_user_id uuid REFERENCES users(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_subscription_orders_referral_manager_paid
  ON subscription_orders(referral_manager_user_id, paid_at DESC)
  WHERE referral_manager_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS acquisition_commission_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manager_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  order_id uuid REFERENCES subscription_orders(id) ON DELETE RESTRICT,
  source_entry_id uuid REFERENCES acquisition_commission_ledger(id) ON DELETE RESTRICT,
  entry_type varchar(24) NOT NULL
    CHECK (entry_type IN ('commission_credit', 'commission_reversal', 'manual_adjustment')),
  sale_amount_irr bigint NOT NULL DEFAULT 0 CHECK (sale_amount_irr >= 0),
  manager_gross_share_irr bigint NOT NULL DEFAULT 0 CHECK (manager_gross_share_irr >= 0),
  withholding_irr bigint NOT NULL DEFAULT 0 CHECK (withholding_irr >= 0),
  net_amount_irr bigint NOT NULL CHECK (net_amount_irr <> 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  note varchar(500),
  created_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (entry_type = 'commission_credit'
      AND order_id IS NOT NULL
      AND source_entry_id IS NULL
      AND manager_gross_share_irr = sale_amount_irr / 2
      AND withholding_irr = manager_gross_share_irr / 10
      AND net_amount_irr = manager_gross_share_irr - withholding_irr)
    OR
    (entry_type = 'commission_reversal'
      AND order_id IS NOT NULL
      AND source_entry_id IS NOT NULL
      AND net_amount_irr < 0)
    OR
    (entry_type = 'manual_adjustment'
      AND order_id IS NULL
      AND source_entry_id IS NULL
      AND note IS NOT NULL
      AND length(btrim(note)) > 0)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_acquisition_commission_order_credit
  ON acquisition_commission_ledger(order_id)
  WHERE entry_type = 'commission_credit';
CREATE UNIQUE INDEX IF NOT EXISTS uq_acquisition_commission_source_reversal
  ON acquisition_commission_ledger(source_entry_id)
  WHERE entry_type = 'commission_reversal';
CREATE INDEX IF NOT EXISTS idx_acquisition_commission_manager_created
  ON acquisition_commission_ledger(manager_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS acquisition_payout_destinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manager_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sheba_ciphertext bytea NOT NULL,
  encryption_key_version varchar(32) NOT NULL,
  sheba_fingerprint varchar(64) NOT NULL,
  masked_sheba varchar(32) NOT NULL,
  holder_name varchar(160) NOT NULL,
  is_verified boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz,
  UNIQUE(manager_user_id, sheba_fingerprint),
  CHECK ((is_verified = false AND verified_at IS NULL) OR (is_verified = true AND verified_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_acquisition_payout_destination_default
  ON acquisition_payout_destinations(manager_user_id)
  WHERE is_default = true AND disabled_at IS NULL;

CREATE TABLE IF NOT EXISTS acquisition_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manager_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  payout_destination_id uuid NOT NULL REFERENCES acquisition_payout_destinations(id) ON DELETE RESTRICT,
  amount_irr bigint NOT NULL CHECK (amount_irr > 0),
  status varchar(20) NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'under_review', 'approved', 'processing', 'paid', 'rejected', 'cancelled', 'failed')),
  idempotency_key varchar(128) NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{20,128}$'),
  requested_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  paid_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  bank_transfer_reference varchar(160),
  rejection_reason varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  paid_at timestamptz,
  UNIQUE(manager_user_id, idempotency_key),
  CHECK (requested_by_user_id = manager_user_id),
  CHECK (reviewed_by_user_id IS NULL OR reviewed_by_user_id <> manager_user_id),
  CHECK (paid_by_user_id IS NULL OR (paid_by_user_id <> manager_user_id AND paid_by_user_id IS DISTINCT FROM reviewed_by_user_id)),
  CHECK ((status <> 'paid') OR (paid_at IS NOT NULL AND paid_by_user_id IS NOT NULL AND length(btrim(COALESCE(bank_transfer_reference, ''))) > 0)),
  CHECK ((status <> 'rejected') OR length(btrim(COALESCE(rejection_reason, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS idx_acquisition_withdrawals_manager_created
  ON acquisition_withdrawals(manager_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_acquisition_withdrawals_status_created
  ON acquisition_withdrawals(status, created_at);

CREATE TABLE IF NOT EXISTS acquisition_wallet_policy (
  id smallint PRIMARY KEY CHECK (id = 1),
  withdrawals_enabled boolean NOT NULL DEFAULT false,
  min_withdrawal_irr bigint,
  max_withdrawal_irr bigint,
  settlement_hold_days smallint,
  daily_limit_irr bigint,
  monthly_limit_irr bigint,
  updated_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (min_withdrawal_irr IS NULL OR min_withdrawal_irr > 0),
  CHECK (max_withdrawal_irr IS NULL OR max_withdrawal_irr > 0),
  CHECK (daily_limit_irr IS NULL OR daily_limit_irr > 0),
  CHECK (monthly_limit_irr IS NULL OR monthly_limit_irr > 0),
  CHECK (settlement_hold_days IS NULL OR settlement_hold_days BETWEEN 0 AND 90),
  CHECK (max_withdrawal_irr IS NULL OR min_withdrawal_irr IS NULL OR max_withdrawal_irr >= min_withdrawal_irr),
  CHECK (
    withdrawals_enabled = false OR
    (min_withdrawal_irr IS NOT NULL AND max_withdrawal_irr IS NOT NULL
     AND settlement_hold_days IS NOT NULL AND daily_limit_irr IS NOT NULL
     AND monthly_limit_irr IS NOT NULL)
  )
);
INSERT INTO acquisition_wallet_policy(id, withdrawals_enabled)
VALUES (1, false)
ON CONFLICT (id) DO NOTHING;

-- Default owner-approved ceiling: 200,000,000 toman = 2,000,000,000 IRR.
-- Preserve any non-null value already configured by the owner.
UPDATE acquisition_wallet_policy
SET daily_limit_irr = 2000000000
WHERE id = 1 AND daily_limit_irr IS NULL;

CREATE TABLE IF NOT EXISTS acquisition_withdrawal_events (
  id bigserial PRIMARY KEY,
  withdrawal_id uuid NOT NULL REFERENCES acquisition_withdrawals(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  from_status varchar(20),
  to_status varchar(20) NOT NULL,
  note varchar(500),
  bank_transfer_reference varchar(160),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_acquisition_withdrawal_events_withdrawal
  ON acquisition_withdrawal_events(withdrawal_id, created_at);

CREATE OR REPLACE FUNCTION prevent_acquisition_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $acquisition_ledger$
BEGIN
  RAISE EXCEPTION 'acquisition financial ledger and withdrawal events are append-only';
END;
$acquisition_ledger$;

DROP TRIGGER IF EXISTS trg_acquisition_commission_ledger_append_only ON acquisition_commission_ledger;
CREATE TRIGGER trg_acquisition_commission_ledger_append_only
BEFORE UPDATE OR DELETE ON acquisition_commission_ledger
FOR EACH ROW EXECUTE FUNCTION prevent_acquisition_ledger_mutation();

DROP TRIGGER IF EXISTS trg_acquisition_withdrawal_events_append_only ON acquisition_withdrawal_events;
CREATE TRIGGER trg_acquisition_withdrawal_events_append_only
BEFORE UPDATE OR DELETE ON acquisition_withdrawal_events
FOR EACH ROW EXECUTE FUNCTION prevent_acquisition_ledger_mutation();

INSERT INTO access_capabilities(capability_key, description) VALUES
  ('acquisition.wallet.read_own', 'Read own acquisition wallet and withdrawal history'),
  ('acquisition.wallet.withdraw_own', 'Request and cancel own acquisition wallet withdrawals'),
  ('finance.payout.review', 'Review or reject acquisition wallet withdrawal requests'),
  ('finance.payout.execute', 'Record completed manual bank transfers for approved withdrawals'),
  ('finance.payout.destination.verify', 'Verify acquisition manager bank payout destinations after manual checks'),
  ('finance.wallet.policy.manage', 'Read and update acquisition wallet withdrawal policy')
ON CONFLICT (capability_key) DO NOTHING;

INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r
JOIN access_capabilities c ON c.capability_key IN ('acquisition.wallet.read_own', 'acquisition.wallet.withdraw_own')
WHERE r.role_key = 'acquisition_manager'
ON CONFLICT DO NOTHING;

INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r
JOIN access_capabilities c ON c.capability_key IN ('finance.payout.review', 'finance.payout.execute', 'finance.payout.destination.verify')
WHERE r.role_key = 'finance'
ON CONFLICT DO NOTHING;

-- Owner access is explicit for capabilities introduced after the original RBAC migration.
INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r
JOIN access_capabilities c ON c.capability_key IN (
  'acquisition.wallet.read_own', 'acquisition.wallet.withdraw_own',
  'finance.payout.review', 'finance.payout.execute', 'finance.payout.destination.verify',
  'finance.wallet.policy.manage'
)
WHERE r.role_key = 'owner'
ON CONFLICT DO NOTHING;

COMMENT ON TABLE acquisition_commission_ledger IS
  'Append-only manager commission ledger. 50 percent gross share and 10 percent deduction are snapshotted per verified sale; reversals are separate negative entries.';
COMMENT ON TABLE acquisition_withdrawals IS
  'Manager withdrawal requests. A payout is only recorded after an authorized finance user enters a real manual bank transfer reference.';
COMMENT ON COLUMN acquisition_payout_destinations.sheba_ciphertext IS
  'Encrypted Sheba bytes only; application encryption key must be external to the database. Never store plaintext Sheba.';
