-- MV-2: per-merchant catalogue.
-- Adds vendor_id to categories, sub_categories and items; backfills every pre-marketplace row to the
-- default vendor (NCLEAN, or the earliest vendor as a fallback — mirrors getDefaultVendorId); and makes a
-- category slug unique per vendor instead of globally, so two merchants can each have a "garment" category.
-- Idempotent: ADD COLUMN IF NOT EXISTS, guarded UPDATEs, DROP/CREATE ... IF [NOT] EXISTS.

ALTER TABLE categories     ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);
ALTER TABLE sub_categories ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);
ALTER TABLE items          ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);

-- Backfill to the default vendor. COALESCE mirrors getDefaultVendorId(): NCLEAN, else the earliest vendor.
UPDATE categories SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;
UPDATE sub_categories SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;
UPDATE items SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;

-- Category slug was globally unique (constraint categories_slug_key); make it unique per vendor.
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_slug_key;
DROP INDEX IF EXISTS categories_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS categories_vendor_slug_uniq ON categories (vendor_id, slug);

-- Per-vendor catalogue listing lookups.
CREATE INDEX IF NOT EXISTS categories_vendor_idx     ON categories (vendor_id);
CREATE INDEX IF NOT EXISTS sub_categories_vendor_idx ON sub_categories (vendor_id);
CREATE INDEX IF NOT EXISTS items_vendor_idx          ON items (vendor_id);
