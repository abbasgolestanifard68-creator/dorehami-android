-- Keep the seeded map plan hidden until an administrator explicitly activates it.
-- Only change the untouched seed row; preserve any administrator-edited plan.
UPDATE subscription_plans
SET is_active = false,
    updated_at = now()
WHERE plan_key = 'map_3_months'
  AND is_active = true
  AND price_irr = 1500000
  AND created_at = updated_at;

COMMENT ON COLUMN subscription_plans.is_active IS
  'An administrator must explicitly activate a priced plan after reviewing map monetization settings.';
