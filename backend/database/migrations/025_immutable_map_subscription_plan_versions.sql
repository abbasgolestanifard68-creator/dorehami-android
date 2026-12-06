-- Make map subscription price versions immutable; active plans can only be retired.
CREATE OR REPLACE FUNCTION enforce_map_subscription_plan_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $plan$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'map subscription plan versions cannot be deleted';
  END IF;

  IF NEW.product_code IS DISTINCT FROM OLD.product_code
     OR NEW.duration_months IS DISTINCT FROM OLD.duration_months
     OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
     OR NEW.vat_amount_minor IS DISTINCT FROM OLD.vat_amount_minor
     OR NEW.commission_base_amount_minor IS DISTINCT FROM OLD.commission_base_amount_minor
     OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.valid_from IS DISTINCT FROM OLD.valid_from
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id THEN
    RAISE EXCEPTION 'map subscription plan price versions are immutable; create a new version';
  END IF;

  IF OLD.is_enabled IS DISTINCT FROM NEW.is_enabled THEN
    IF OLD.is_enabled IS NOT TRUE
       OR NEW.is_enabled IS NOT FALSE
       OR OLD.valid_until IS NOT NULL
       OR NEW.valid_until IS NULL
       OR NEW.valid_until < OLD.valid_from THEN
      RAISE EXCEPTION 'an enabled plan can only be disabled once with a retirement timestamp';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.valid_until IS DISTINCT FROM NEW.valid_until THEN
    RAISE EXCEPTION 'map subscription plan retirement time is immutable';
  END IF;

  RETURN NEW;
END;
$plan$;

DROP TRIGGER IF EXISTS trg_map_subscription_plan_immutable ON map_subscription_plans;
CREATE TRIGGER trg_map_subscription_plan_immutable
  BEFORE UPDATE OR DELETE ON map_subscription_plans
  FOR EACH ROW EXECUTE FUNCTION enforce_map_subscription_plan_immutability();

COMMENT ON FUNCTION enforce_map_subscription_plan_immutability() IS
  'Plan price, VAT and approved commission base are immutable snapshots. An enabled version may only be retired; changing price requires a new version.';
