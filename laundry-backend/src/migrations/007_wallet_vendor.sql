-- MV-3: per-merchant wallet packages and tagged credits (global balance unchanged).
-- The customer wallet balance stays one global balance per user (wallets table untouched, no change to the
-- live ordering/refund money path). We only tag WHO a package / credit belongs to:
--   * wallet_packages.vendor_id  — the merchant that offers the top-up package
--   * wallet_transactions.vendor_id — the merchant that funded a credit (admin_credit / package), for
--     attribution in reports and the merchant's own credit history.
-- Existing rows are pre-marketplace, so they backfill to the default vendor (NCLEAN). Idempotent.

ALTER TABLE wallet_packages     ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);

UPDATE wallet_packages SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;
UPDATE wallet_transactions SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;

CREATE INDEX IF NOT EXISTS wallet_packages_vendor_idx     ON wallet_packages (vendor_id);
CREATE INDEX IF NOT EXISTS wallet_transactions_vendor_idx ON wallet_transactions (vendor_id);
