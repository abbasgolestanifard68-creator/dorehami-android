-- Canonical money-unit documentation and paid-plan term constraints.
-- IRR means Rial in the database/API; Toman conversion is presentation-only.

ALTER TABLE map_subscription_plans
  DROP CONSTRAINT IF EXISTS map_subscription_plans_duration_months_check;
ALTER TABLE map_subscription_plans
  ADD CONSTRAINT map_subscription_plans_duration_months_check
  CHECK (duration_months IN (3, 6));

ALTER TABLE user_map_subscriptions
  DROP CONSTRAINT IF EXISTS user_map_subscriptions_duration_months_check;
ALTER TABLE user_map_subscriptions
  ADD CONSTRAINT user_map_subscriptions_duration_months_check
  CHECK (duration_months IN (3, 6));

COMMENT ON COLUMN map_subscription_plans.amount_minor IS
  'Integer amount in the currency code stored on this plan. For IRR, the integer unit is Rial, not Toman.';
COMMENT ON COLUMN map_subscription_plans.vat_amount_minor IS
  'Integer VAT amount in the plan currency unit; for IRR the unit is Rial. VAT is independent of commission base.';
COMMENT ON COLUMN map_subscription_plans.commission_base_amount_minor IS
  'Owner/accounting-approved integer commission base in the plan currency unit; for IRR the unit is Rial.';
COMMENT ON COLUMN subscription_orders.amount_minor IS
  'Server-snapshotted integer order total in currency_code units; IRR values are Rial.';
COMMENT ON COLUMN subscription_orders.vat_amount_minor IS
  'Server-snapshotted VAT component in currency_code units; IRR values are Rial.';
COMMENT ON COLUMN subscription_orders.commission_base_amount_minor IS
  'Server-snapshotted approved revenue-share base in currency_code units; IRR values are Rial.';
COMMENT ON COLUMN payment_transactions.amount_minor IS
  'Exact integer payment amount in currency_code units; for IRR, provider amounts are Rial.';
COMMENT ON COLUMN payment_refunds.amount_minor IS
  'Exact integer refund amount in currency_code units; for IRR, provider amounts are Rial.';
COMMENT ON COLUMN referral_commission_ledger.eligible_base_amount_minor IS
  'Exact signed integer commission base in currency_code units; for IRR, ledger amounts are Rial.';
