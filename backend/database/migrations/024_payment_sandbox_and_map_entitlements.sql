-- Payment sandbox and map-subscription entitlement foundation.
-- No provider is enabled and no subscription plan is seeded by this migration.

CREATE TABLE IF NOT EXISTS map_subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_code varchar(64) NOT NULL DEFAULT 'map_subscription',
  duration_months smallint NOT NULL CHECK (duration_months IN (1, 3, 6)),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  vat_amount_minor bigint NOT NULL DEFAULT 0 CHECK (vat_amount_minor >= 0),
  commission_base_amount_minor bigint NOT NULL CHECK (commission_base_amount_minor >= 0),
  currency_code char(3) NOT NULL DEFAULT 'IRR' CHECK (currency_code ~ '^[A-Z]{3}$'),
  is_enabled boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  CHECK (vat_amount_minor <= amount_minor),
  CHECK (commission_base_amount_minor <= amount_minor),
  CHECK (valid_until IS NULL OR valid_until > valid_from),
  UNIQUE (product_code, duration_months, version)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_map_subscription_plan_enabled_duration
  ON map_subscription_plans (product_code, duration_months)
  WHERE is_enabled;

CREATE INDEX IF NOT EXISTS idx_map_subscription_plans_available
  ON map_subscription_plans (product_code, duration_months, valid_from)
  WHERE is_enabled;

ALTER TABLE subscription_orders
  ADD COLUMN IF NOT EXISTS plan_price_id uuid REFERENCES map_subscription_plans(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS plan_version integer;

CREATE INDEX IF NOT EXISTS idx_subscription_orders_plan_price
  ON subscription_orders (plan_price_id)
  WHERE plan_price_id IS NOT NULL;

ALTER TABLE payment_transactions
  ADD COLUMN IF NOT EXISTS idempotency_key varchar(120),
  ADD COLUMN IF NOT EXISTS checkout_url text,
  ADD COLUMN IF NOT EXISTS checkout_expires_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_transactions_provider_idempotency
  ON payment_transactions (provider, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_map_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  source_order_id uuid NOT NULL UNIQUE REFERENCES subscription_orders(id) ON DELETE RESTRICT,
  plan_code varchar(64) NOT NULL,
  duration_months smallint NOT NULL CHECK (duration_months IN (1, 3, 6)),
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'expired', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_user_map_subscriptions_access
  ON user_map_subscriptions (user_id, expires_at DESC)
  WHERE status = 'active';

ALTER TABLE payment_webhook_receipts
  ADD COLUMN IF NOT EXISTS processing_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0);

COMMENT ON TABLE map_subscription_plans IS
  'Versioned server-owned map subscription prices. Plans are disabled by default and require an explicit owner policy change before checkout.';
COMMENT ON COLUMN map_subscription_plans.commission_base_amount_minor IS
  'Explicit owner/accounting-approved revenue-share base. It is not automatically derived from total price or VAT.';
COMMENT ON TABLE user_map_subscriptions IS
  'Map access entitlements created only from a server-confirmed paid order. One entitlement per source order.';
COMMENT ON COLUMN payment_transactions.idempotency_key IS
  'Client-supplied idempotency key scoped to provider; used only to prevent duplicate checkout creation.';
COMMENT ON COLUMN payment_transactions.checkout_url IS
  'Provider checkout URL. Never log this value or expose it to other accounts.';
COMMENT ON COLUMN payment_webhook_receipts.attempt_count IS
  'Number of times the exact provider event has been claimed for processing.';
