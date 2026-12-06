-- A subscription order can be settled by only one confirmed payment transaction.
-- Failed and pending attempts remain available for audit/retry.

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_transactions_single_confirmed_order
  ON payment_transactions (order_id)
  WHERE status = 'confirmed';

COMMENT ON INDEX uq_payment_transactions_single_confirmed_order IS
  'Prevents two successful gateway transactions from settling the same subscription order.';
