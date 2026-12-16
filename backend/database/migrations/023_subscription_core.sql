-- Subscription and map-access policy foundation. Additive only; no live payment or migration.
CREATE TABLE IF NOT EXISTS map_access_policy (
  id smallint PRIMARY KEY CHECK (id = 1),
  threshold_count bigint NOT NULL DEFAULT 200000 CHECK (threshold_count = 200000),
  grace_period_days smallint NOT NULL DEFAULT 7 CHECK (grace_period_days = 7),
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO map_access_policy(id, threshold_count, grace_period_days)
VALUES (1, 200000, 7)
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION prevent_map_access_policy_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $map_policy$
BEGIN
  RAISE EXCEPTION 'map access threshold policy is immutable; change it only through a reviewed migration';
END;
$map_policy$;

DROP TRIGGER IF EXISTS trg_map_access_policy_immutable ON map_access_policy;
CREATE TRIGGER trg_map_access_policy_immutable
BEFORE UPDATE OR DELETE ON map_access_policy
FOR EACH ROW EXECUTE FUNCTION prevent_map_access_policy_mutation();

CREATE TABLE IF NOT EXISTS map_access_threshold_events (
  id smallint PRIMARY KEY CHECK (id = 1),
  eligible_count_at_threshold bigint NOT NULL CHECK (eligible_count_at_threshold >= 200000),
  eligibility_policy_version varchar(64) NOT NULL CHECK (length(btrim(eligibility_policy_version)) > 0),
  threshold_reached_at timestamptz NOT NULL DEFAULT now(),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_key varchar(48) NOT NULL UNIQUE,
  duration_months smallint NOT NULL UNIQUE CHECK (duration_months IN (3, 6)),
  price_irr bigint,
  currency varchar(3) NOT NULL DEFAULT 'IRR' CHECK (currency = 'IRR'),
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (price_irr IS NULL OR price_irr > 0),
  CHECK (NOT is_active OR price_irr IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS subscription_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  plan_key_snapshot varchar(48) NOT NULL,
  duration_months_snapshot smallint NOT NULL CHECK (duration_months_snapshot IN (3, 6)),
  amount_irr_snapshot bigint NOT NULL CHECK (amount_irr_snapshot > 0),
  currency_snapshot varchar(3) NOT NULL CHECK (currency_snapshot = 'IRR'),
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'expired', 'canceled', 'refunded', 'payment_failed')),
  idempotency_key varchar(128) NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{20,128}$'),
  payment_provider varchar(48),
  provider_order_id varchar(160),
  auto_renew_consent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  CHECK (provider_order_id IS NULL OR payment_provider IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_orders_user_idempotency
  ON subscription_orders(user_id, idempotency_key);
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_orders_provider_reference
  ON subscription_orders(payment_provider, provider_order_id)
  WHERE payment_provider IS NOT NULL AND provider_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_subscription_orders_user_created
  ON subscription_orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_orders_status_created
  ON subscription_orders(status, created_at);
CREATE INDEX IF NOT EXISTS idx_subscription_orders_created
  ON subscription_orders(created_at DESC);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES subscription_orders(id) ON DELETE RESTRICT,
  provider varchar(48) NOT NULL,
  provider_transaction_id varchar(160) NOT NULL,
  amount_irr bigint NOT NULL CHECK (amount_irr > 0),
  currency varchar(3) NOT NULL CHECK (currency = 'IRR'),
  status varchar(16) NOT NULL CHECK (status IN ('verified', 'failed', 'refunded')),
  signature_verified boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_transaction_id),
  CHECK (status <> 'verified' OR (signature_verified = true AND verified_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_order_created
  ON payment_transactions(order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  entitlement_key varchar(48) NOT NULL CHECK (entitlement_key = 'map'),
  source_order_id uuid NOT NULL UNIQUE REFERENCES subscription_orders(id) ON DELETE RESTRICT,
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_user_entitlements_user_active
  ON user_entitlements(user_id, entitlement_key, expires_at DESC)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS subscription_events (
  id bigserial PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  order_id uuid REFERENCES subscription_orders(id) ON DELETE SET NULL,
  event_type varchar(32) NOT NULL
    CHECK (event_type IN ('order_created', 'payment_verified', 'payment_failed', 'entitlement_activated', 'entitlement_expired', 'subscription_canceled', 'refund_created', 'refund_verified')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_subscription_events_user_created
  ON subscription_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_events_order_created
  ON subscription_events(order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS refund_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES subscription_orders(id) ON DELETE RESTRICT,
  provider varchar(48) NOT NULL,
  provider_refund_id varchar(160),
  amount_irr bigint NOT NULL CHECK (amount_irr > 0),
  reason varchar(500) NOT NULL CHECK (length(btrim(reason)) > 0),
  status varchar(16) NOT NULL CHECK (status IN ('pending', 'verified', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz,
  CHECK (status <> 'verified' OR verified_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_refund_records_provider_reference
  ON refund_records(provider, provider_refund_id)
  WHERE provider_refund_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_refund_records_order_created
  ON refund_records(order_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_subscription_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $subscription_audit$
BEGIN
  RAISE EXCEPTION 'subscription audit records are append-only';
END;
$subscription_audit$;

DROP TRIGGER IF EXISTS trg_subscription_events_append_only ON subscription_events;
CREATE TRIGGER trg_subscription_events_append_only
BEFORE UPDATE OR DELETE ON subscription_events
FOR EACH ROW EXECUTE FUNCTION prevent_subscription_audit_mutation();

DROP TRIGGER IF EXISTS trg_map_access_threshold_events_append_only ON map_access_threshold_events;
CREATE TRIGGER trg_map_access_threshold_events_append_only
BEFORE UPDATE OR DELETE ON map_access_threshold_events
FOR EACH ROW EXECUTE FUNCTION prevent_subscription_audit_mutation();

INSERT INTO subscription_plans(plan_key, duration_months, price_irr, currency, is_active)
VALUES
  ('map_3_months', 3, 1500000, 'IRR', true),
  ('map_6_months', 6, NULL, 'IRR', false)
ON CONFLICT (plan_key) DO NOTHING;

COMMENT ON TABLE map_access_threshold_events IS
  'Immutable one-time record of the 200,000 eligible-account threshold. Purchase opens seven calendar days after threshold_reached_at.';
COMMENT ON TABLE subscription_orders IS
  'Payment orders with immutable plan/amount snapshots; client-supplied prices are never trusted.';
COMMENT ON TABLE user_entitlements IS
  'Server-issued map subscription entitlements, created only after verified provider payment.';
COMMENT ON TABLE subscription_events IS
  'Append-only subscription and entitlement audit history.';
COMMENT ON TABLE refund_records IS
  'Refund ledger entries; never delete or rewrite historical payments.';
