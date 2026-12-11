-- SA-5: record who funded an order's discount on each settlement, for auditable attribution.
-- 'none' = no promo, 'vendor' = vendor-funded (commission on collected total, unchanged),
-- 'platform' = global/platform-funded (vendor made whole on the pre-discount amount).
ALTER TABLE order_settlements ADD COLUMN IF NOT EXISTS discount_funded_by VARCHAR(10) NOT NULL DEFAULT 'none';
