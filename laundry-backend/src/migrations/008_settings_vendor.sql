-- MV-4: per-merchant settings cluster — GST, Services (wash types), FAQ, Serviceable Areas.
-- Adds vendor_id to each and re-scopes their uniqueness per vendor. Invoice numbering (locations.invoice_*)
-- and invoice-printing settings (invoice_settings, keyed by location_id) already scope by store and are NOT
-- touched here. Content legal pages (contents) stay platform-global (no vendor_id). Idempotent.
-- Existing rows are pre-marketplace → backfill to the default vendor (NCLEAN); pincodes take their store's vendor.

-- ===== GST settings: one row per vendor (was a single global row) =====
ALTER TABLE gst_settings ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);
UPDATE gst_settings SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS gst_settings_vendor_uniq ON gst_settings (vendor_id);

-- ===== Services (wash types): per-vendor code + one default per vendor =====
ALTER TABLE services ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);
UPDATE services SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;
ALTER TABLE services DROP CONSTRAINT IF EXISTS services_code_key;
DROP INDEX IF EXISTS services_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS services_vendor_code_uniq ON services (vendor_id, code);
DROP INDEX IF EXISTS services_one_default;
CREATE UNIQUE INDEX IF NOT EXISTS services_vendor_one_default ON services (vendor_id) WHERE is_default;
CREATE INDEX IF NOT EXISTS services_vendor_idx ON services (vendor_id);

-- ===== FAQ: per-vendor (legal content pages stay global) =====
ALTER TABLE faqs ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);
UPDATE faqs SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;
CREATE INDEX IF NOT EXISTS faqs_vendor_idx ON faqs (vendor_id);

-- ===== Serviceable pincodes: per-vendor (a pincode may be served by more than one merchant) =====
ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);
UPDATE serviceable_pincodes sp SET vendor_id = l.vendor_id
  FROM locations l WHERE sp.location_id = l.id AND sp.vendor_id IS NULL;
UPDATE serviceable_pincodes SET vendor_id = COALESCE(
  (SELECT id FROM vendors WHERE code = 'NCLEAN' LIMIT 1),
  (SELECT id FROM vendors ORDER BY sort_order ASC, created_at ASC LIMIT 1)
) WHERE vendor_id IS NULL;
ALTER TABLE serviceable_pincodes DROP CONSTRAINT IF EXISTS serviceable_pincodes_pincode_key;
DROP INDEX IF EXISTS serviceable_pincodes_pincode_key;
DROP INDEX IF EXISTS idx_serviceable_pincodes_pincode;
CREATE UNIQUE INDEX IF NOT EXISTS serviceable_pincodes_vendor_uniq ON serviceable_pincodes (vendor_id, pincode);
CREATE INDEX IF NOT EXISTS serviceable_pincodes_vendor_idx ON serviceable_pincodes (vendor_id);
