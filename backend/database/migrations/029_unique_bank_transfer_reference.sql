-- A bank transfer reference must identify at most one recorded payout.
-- Historical duplicate references, if any, must be reconciled before applying this migration.
CREATE UNIQUE INDEX IF NOT EXISTS uq_acquisition_withdrawal_bank_transfer_reference
  ON acquisition_withdrawals (upper(btrim(bank_transfer_reference)))
  WHERE bank_transfer_reference IS NOT NULL AND length(btrim(bank_transfer_reference)) > 0;

COMMENT ON INDEX uq_acquisition_withdrawal_bank_transfer_reference IS
  'Prevents the same normalized bank transfer reference from being recorded against multiple acquisition withdrawals.';
