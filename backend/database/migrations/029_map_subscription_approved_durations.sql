-- Align the purchasable map plans with the owner's approved durations and prices.
-- Amounts are stored in IRR: 50,000 / 150,000 / 1,000,000 Toman.
-- All seed plans remain inactive until the purchase window opens and the owner activates them.
ALTER TABLE subscription_plans
  DROP CONSTRAINT IF EXISTS subscription_plans_duration_months_check;
ALTER TABLE subscription_plans
  ADD CONSTRAINT subscription_plans_duration_months_check
  CHECK (duration_months IN (1, 3, 6, 12));

ALTER TABLE subscription_orders
  DROP CONSTRAINT IF EXISTS subscription_orders_duration_months_snapshot_check;
ALTER TABLE subscription_orders
  ADD CONSTRAINT subscription_orders_duration_months_snapshot_check
  CHECK (duration_months_snapshot IN (1, 3, 6, 12));

-- The six-month option was superseded by the approved one-year option.
-- Retain the historical row and its price for referential/audit integrity, but make it non-purchasable.
UPDATE subscription_plans
SET is_active = false, updated_at = now()
WHERE plan_key = 'map_6_months' AND is_active = true;

INSERT INTO subscription_plans(plan_key, duration_months, price_irr, currency, is_active)
SELECT 'map_1_month', 1, 500000, 'IRR', false
WHERE NOT EXISTS (SELECT 1 FROM subscription_plans WHERE duration_months = 1)
ON CONFLICT (plan_key) DO NOTHING;

INSERT INTO subscription_plans(plan_key, duration_months, price_irr, currency, is_active)
SELECT 'map_12_months', 12, 10000000, 'IRR', false
WHERE NOT EXISTS (SELECT 1 FROM subscription_plans WHERE duration_months = 12)
ON CONFLICT (plan_key) DO NOTHING;

-- Keep the approved three-month price exact, without activating its plan.
UPDATE subscription_plans
SET price_irr = 1500000, is_active = false, updated_at = now()
WHERE plan_key = 'map_3_months' AND price_irr = 1500000;

COMMENT ON TABLE subscription_plans IS
  'Map subscription plans use approved durations of 1, 3 and 12 months; seed plans stay inactive until owner activation.';
