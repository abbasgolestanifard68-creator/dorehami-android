-- Additive finance foundation for map subscriptions and acquisition-manager revenue share.
-- This migration is intentionally not executed by this change.
-- Financial writes must be performed by backend services in transactions.

CREATE TABLE IF NOT EXISTS acquisition_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manager_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  code varchar(64) NOT NULL UNIQUE,
  title varchar(120),
  created_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz,
  CONSTRAINT chk_acquisition_link_code CHECK (code ~ '^[A-Za-z0-9_-]{6,64}$'),
  CONSTRAINT chk_acquisition_link_disabled_time CHECK (disabled_at IS NULL OR disabled_at >= created_at)
);

CREATE INDEX IF NOT EXISTS idx_acquisition_links_manager_created
  ON acquisition_links (manager_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS acquisition_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  acquisition_link_id uuid NOT NULL REFERENCES acquisition_links(id) ON DELETE RESTRICT,
  attribution_method varchar(32) NOT NULL DEFAULT 'referral_link'
    CHECK (attribution_method IN ('referral_link', 'owner_assignment', 'manual_correction')),
  policy_version varchar(32) NOT NULL,
  attributed_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_acquisition_attributions_user_time
  ON acquisition_attributions (user_id, attributed_at DESC);
CREATE INDEX IF NOT EXISTS idx_acquisition_attributions_link_time
  ON acquisition_attributions (acquisition_link_id, attributed_at DESC);

CREATE TABLE IF NOT EXISTS subscription_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  order_number varchar(64) NOT NULL UNIQUE,
  product_code varchar(64) NOT NULL,
  duration_months smallint NOT NULL CHECK (duration_months > 0),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  vat_amount_minor bigint NOT NULL DEFAULT 0 CHECK (vat_amount_minor >= 0),
  commission_base_amount_minor bigint NOT NULL CHECK (commission_base_amount_minor >= 0),
  currency_code char(3) NOT NULL DEFAULT 'IRR'
    CHECK (currency_code ~ '^[A-Z]{3}$'),
  acquisition_link_id uuid REFERENCES acquisition_links(id) ON DELETE RESTRICT,
  attribution_id uuid REFERENCES acquisition_attributions(id) ON DELETE RESTRICT,
  status varchar(24) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'partially_refunded', 'refunded', 'failed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  expires_at timestamptz,
  CHECK (vat_amount_minor <= amount_minor),
  CHECK (commission_base_amount_minor <= amount_minor),
  CHECK (paid_at IS NULL OR paid_at >= created_at),
  CHECK (expires_at IS NULL OR paid_at IS NOT NULL),
  CHECK (status NOT IN ('paid', 'partially_refunded', 'refunded') OR paid_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_subscription_orders_user_created
  ON subscription_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_orders_status_created
  ON subscription_orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_orders_link_paid
  ON subscription_orders (acquisition_link_id, paid_at DESC)
  WHERE paid_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES subscription_orders(id) ON DELETE RESTRICT,
  provider varchar(40) NOT NULL,
  provider_transaction_id varchar(160),
  provider_reference varchar(160),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency_code char(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'failed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz,
  CHECK (verified_at IS NULL OR verified_at >= created_at),
  CHECK (status <> 'confirmed' OR verified_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_transactions_provider_transaction
  ON payment_transactions (provider, provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payment_transactions_order_created
  ON payment_transactions (order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_webhook_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider varchar(40) NOT NULL,
  provider_event_id varchar(180) NOT NULL,
  event_type varchar(100) NOT NULL,
  payload_hash char(64) NOT NULL,
  processing_status varchar(16) NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received', 'processing', 'processed', 'failed', 'ignored')),
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  failure_code varchar(80),
  CONSTRAINT uq_payment_webhook_provider_event UNIQUE (provider, provider_event_id),
  CHECK (payload_hash ~ '^[a-f0-9]{64}$'),
  CHECK (processed_at IS NULL OR processed_at >= received_at)
);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_receipts_status_received
  ON payment_webhook_receipts (processing_status, received_at);

CREATE TABLE IF NOT EXISTS payment_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES subscription_orders(id) ON DELETE RESTRICT,
  payment_transaction_id uuid NOT NULL REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  provider varchar(40) NOT NULL,
  provider_refund_id varchar(180),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency_code char(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'failed')),
  reason_code varchar(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  CHECK (confirmed_at IS NULL OR confirmed_at >= created_at),
  CHECK (status <> 'confirmed' OR confirmed_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_refunds_provider_refund
  ON payment_refunds (provider, provider_refund_id)
  WHERE provider_refund_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payment_refunds_order_created
  ON payment_refunds (order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS referral_commission_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES subscription_orders(id) ON DELETE RESTRICT,
  refund_id uuid REFERENCES payment_refunds(id) ON DELETE RESTRICT,
  manager_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  acquisition_link_id uuid REFERENCES acquisition_links(id) ON DELETE RESTRICT,
  event_type varchar(16) NOT NULL CHECK (event_type IN ('sale', 'refund', 'adjustment')),
  source_event_key varchar(220) NOT NULL UNIQUE,
  eligible_base_amount_minor bigint NOT NULL,
  currency_code char(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  manager_share_rate_bps integer NOT NULL DEFAULT 5000
    CHECK (manager_share_rate_bps BETWEEN 0 AND 10000),
  manager_gross_share_minor bigint NOT NULL,
  dorehami_gross_share_minor bigint NOT NULL,
  manager_tax_rate_bps integer NOT NULL DEFAULT 1000
    CHECK (manager_tax_rate_bps BETWEEN 0 AND 10000),
  manager_tax_amount_minor bigint NOT NULL DEFAULT 0,
  manager_net_amount_minor bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  CHECK (manager_gross_share_minor + dorehami_gross_share_minor = eligible_base_amount_minor),
  CHECK (manager_net_amount_minor = manager_gross_share_minor - manager_tax_amount_minor),
  CHECK (
    manager_user_id IS NOT NULL
    OR (manager_gross_share_minor = 0 AND manager_tax_amount_minor = 0 AND manager_net_amount_minor = 0)
  ),
  CHECK (
    (event_type = 'sale' AND refund_id IS NULL AND eligible_base_amount_minor >= 0)
    OR (event_type = 'refund' AND refund_id IS NOT NULL AND eligible_base_amount_minor <= 0)
    OR event_type = 'adjustment'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_ledger_sale_per_order
  ON referral_commission_ledger (order_id)
  WHERE event_type = 'sale';
CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_ledger_refund
  ON referral_commission_ledger (refund_id)
  WHERE refund_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referral_ledger_manager_created
  ON referral_commission_ledger (manager_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_referral_ledger_order_created
  ON referral_commission_ledger (order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS referral_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number varchar(64) NOT NULL UNIQUE,
  manager_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  period_start date NOT NULL,
  period_end date NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'issued', 'void')),
  currency_code char(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  gross_sales_amount_minor bigint NOT NULL DEFAULT 0,
  vat_amount_minor bigint NOT NULL DEFAULT 0,
  refund_amount_minor bigint NOT NULL DEFAULT 0,
  eligible_base_amount_minor bigint NOT NULL DEFAULT 0,
  manager_gross_share_minor bigint NOT NULL DEFAULT 0,
  manager_tax_rate_bps integer NOT NULL DEFAULT 1000
    CHECK (manager_tax_rate_bps BETWEEN 0 AND 10000),
  manager_tax_amount_minor bigint NOT NULL DEFAULT 0,
  other_deductions_amount_minor bigint NOT NULL DEFAULT 0,
  manager_net_amount_minor bigint NOT NULL DEFAULT 0,
  issued_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  CHECK (period_end >= period_start),
  CHECK (issued_at IS NULL OR issued_at >= created_at),
  CHECK (status <> 'issued' OR issued_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_referral_invoices_manager_period
  ON referral_invoices (manager_user_id, period_start DESC, period_end DESC);

CREATE TABLE IF NOT EXISTS referral_invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES referral_invoices(id) ON DELETE RESTRICT,
  ledger_entry_id uuid NOT NULL REFERENCES referral_commission_ledger(id) ON DELETE RESTRICT,
  line_description varchar(240) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_referral_invoice_ledger_line UNIQUE (invoice_id, ledger_entry_id)
);

CREATE INDEX IF NOT EXISTS idx_referral_invoice_lines_invoice
  ON referral_invoice_lines (invoice_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_invoice_ledger_entry
  ON referral_invoice_lines (ledger_entry_id);

-- Ledger rows are append-only. Corrections must be represented by a new adjustment row.
CREATE OR REPLACE FUNCTION prevent_referral_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'referral_commission_ledger is append-only; add an adjustment row instead';
END;
$$;

DROP TRIGGER IF EXISTS trg_referral_ledger_immutable ON referral_commission_ledger;
CREATE TRIGGER trg_referral_ledger_immutable
  BEFORE UPDATE OR DELETE ON referral_commission_ledger
  FOR EACH ROW EXECUTE FUNCTION prevent_referral_ledger_mutation();

COMMENT ON TABLE referral_commission_ledger IS
  'Append-only manager/platform revenue split ledger. Default manager withholding rate is 1000 basis points (10%), subject to legal/accounting validation.';
COMMENT ON COLUMN referral_commission_ledger.manager_tax_rate_bps IS
  'Product default: 1000 bps (10%) of manager gross share; not a declaration of statutory VAT or final income-tax liability.';
COMMENT ON TABLE payment_webhook_receipts IS
  'Idempotency receipts for provider events; store only payload hashes and minimal non-sensitive metadata.';

COMMENT ON COLUMN subscription_orders.commission_base_amount_minor IS
  'Server-calculated commission base snapshot, separate from the total amount paid and separately identified VAT.';
COMMENT ON COLUMN subscription_orders.vat_amount_minor IS
  'Separately identified VAT amount when applicable; never inferred from the manager 10% withholding setting.';

-- Attribution identity and history are immutable. Disable a link instead of
-- changing its owner/code, and append a new attribution rather than rewriting history.
CREATE OR REPLACE FUNCTION prevent_acquisition_link_identity_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.manager_user_id IS DISTINCT FROM OLD.manager_user_id
     OR NEW.code IS DISTINCT FROM OLD.code THEN
    RAISE EXCEPTION 'acquisition link owner and code are immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_acquisition_link_identity_immutable ON acquisition_links;
CREATE TRIGGER trg_acquisition_link_identity_immutable
  BEFORE UPDATE ON acquisition_links
  FOR EACH ROW EXECUTE FUNCTION prevent_acquisition_link_identity_change();

CREATE OR REPLACE FUNCTION prevent_acquisition_attribution_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'acquisition attributions are append-only; record a correction instead';
END;
$$;

DROP TRIGGER IF EXISTS trg_acquisition_attribution_immutable ON acquisition_attributions;
CREATE TRIGGER trg_acquisition_attribution_immutable
  BEFORE UPDATE OR DELETE ON acquisition_attributions
  FOR EACH ROW EXECUTE FUNCTION prevent_acquisition_attribution_mutation();
