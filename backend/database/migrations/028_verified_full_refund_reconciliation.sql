-- Finance-only reconciliation for provider-confirmed full subscription refunds.
-- This does not call a payment provider or initiate a refund.

CREATE UNIQUE INDEX IF NOT EXISTS uq_refund_records_one_active_per_order
  ON refund_records(order_id)
  WHERE status IN ('pending', 'verified');

INSERT INTO access_capabilities(capability_key, description) VALUES
  ('finance.subscription.refund.verify', 'Reconcile a full refund already verified in the payment provider dashboard and reverse referral commission')
ON CONFLICT (capability_key) DO NOTHING;

INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT r.id, c.id
FROM access_roles r
JOIN access_capabilities c
  ON c.capability_key = 'finance.subscription.refund.verify'
WHERE r.role_key IN ('owner', 'finance')
ON CONFLICT DO NOTHING;

COMMENT ON INDEX uq_refund_records_one_active_per_order IS
  'Prevents more than one pending or verified refund record for a subscription order; failed attempts remain auditable.';
