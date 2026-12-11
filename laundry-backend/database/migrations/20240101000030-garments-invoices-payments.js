'use strict';

/**
 * Garment-level pricing and tags, invoices, payments ledger, receiving, settings and integrations.
 * Additive only: new tables and nullable / defaulted columns. Existing data is kept; paid orders are
 * copied into the payments ledger and every order gets amount_paid and order_source.
 * See docs/ENHANCEMENT-AUDIT.md section 4.
 */
module.exports = {
  async up(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);

    // ----- Service master -----
    await q(`CREATE TABLE IF NOT EXISTS services (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name VARCHAR(80) NOT NULL,
      code VARCHAR(30) NOT NULL UNIQUE,
      description TEXT,
      icon VARCHAR(40),
      is_default BOOLEAN NOT NULL DEFAULT false,
      is_active BOOLEAN NOT NULL DEFAULT true,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await q('CREATE UNIQUE INDEX IF NOT EXISTS services_one_default ON services (is_default) WHERE is_default');
    await q(`INSERT INTO services (name, code, description, icon, is_default, sort_order) VALUES
      ('Laundry', 'LAUNDRY', 'Wash and iron (catalogue price)', 'washing', true, 1),
      ('Dry Cleaning', 'DRY_CLEAN', 'Solvent dry cleaning', 'dry_clean', false, 2),
      ('Steam Ironing', 'IRON', 'Ironing only', 'iron', false, 3)
      ON CONFLICT (code) DO NOTHING`);

    await q(`CREATE TABLE IF NOT EXISTS service_item_prices (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      service_id UUID NOT NULL REFERENCES services(id) ON DELETE CASCADE,
      item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      price DECIMAL(10,2) NOT NULL CHECK (price >= 0),
      is_available BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (service_id, item_id)
    )`);

    // ----- Orders: payment balance, source, receiving and pricing state -----
    await q(`ALTER TABLE bookings
      ADD COLUMN IF NOT EXISTS amount_paid DECIMAL(10,2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS order_source VARCHAR(20),
      ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS received_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS verification_status VARCHAR(20),
      ADD COLUMN IF NOT EXISTS pricing_status VARCHAR(20),
      ADD COLUMN IF NOT EXISTS pricing_finalized_at TIMESTAMPTZ`);
    await q(`UPDATE bookings SET order_source = CASE
        WHEN order_type = 'offline' THEN 'pos'
        WHEN booking_type = 'bulk_pickup' THEN 'pickup'
        ELSE 'app' END
      WHERE order_source IS NULL`);
    await q("UPDATE bookings SET amount_paid = total WHERE payment_status = 'paid' AND amount_paid = 0");
    // A repeated POS submit (same key at the same store) can't create a second bill
    await q(`CREATE UNIQUE INDEX IF NOT EXISTS bookings_offline_idempotency_key
      ON bookings (location_id, idempotency_key) WHERE idempotency_key IS NOT NULL AND order_type = 'offline'`);

    await q(`ALTER TABLE booking_items
      ADD COLUMN IF NOT EXISTS service_id UUID REFERENCES services(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS pickup_quantity INTEGER,
      ADD COLUMN IF NOT EXISTS received_quantity INTEGER,
      ADD COLUMN IF NOT EXISTS receive_condition VARCHAR(60),
      ADD COLUMN IF NOT EXISTS receive_note TEXT`);

    await q('ALTER TABLE booking_events ADD COLUMN IF NOT EXISTS details JSONB');

    // ----- Individual garments -----
    await q(`CREATE TABLE IF NOT EXISTS booking_garments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      booking_item_id UUID REFERENCES booking_items(id) ON DELETE SET NULL,
      item_id UUID REFERENCES items(id) ON DELETE SET NULL,
      service_id UUID REFERENCES services(id) ON DELETE SET NULL,
      sequence INTEGER NOT NULL,
      tag_number VARCHAR(48) NOT NULL UNIQUE,
      name VARCHAR(120) NOT NULL,
      description VARCHAR(255),
      brand VARCHAR(80),
      fabric VARCHAR(60),
      color VARCHAR(60),
      size VARCHAR(30),
      condition VARCHAR(60),
      remarks TEXT,
      default_price DECIMAL(10,2),
      price DECIMAL(10,2) NOT NULL CHECK (price >= 0),
      discount DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
      extra_charges DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (extra_charges >= 0),
      line_total DECIMAL(10,2) NOT NULL CHECK (line_total >= 0),
      status VARCHAR(20) NOT NULL DEFAULT 'received',
      tag_print_count INTEGER NOT NULL DEFAULT 0,
      tag_printed_at TIMESTAMPTZ,
      cloned_from_id UUID REFERENCES booking_garments(id) ON DELETE SET NULL,
      created_by UUID REFERENCES users(id) ON DELETE SET NULL,
      updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (booking_id, sequence)
    )`);
    await q('CREATE INDEX IF NOT EXISTS booking_garments_booking ON booking_garments (booking_id)');

    await q(`CREATE TABLE IF NOT EXISTS garment_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      garment_id UUID REFERENCES booking_garments(id) ON DELETE SET NULL,
      booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      tag_number VARCHAR(48),
      type VARCHAR(30) NOT NULL,
      from_value VARCHAR(60),
      to_value VARCHAR(60),
      note TEXT,
      actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await q('CREATE INDEX IF NOT EXISTS garment_events_garment ON garment_events (garment_id, created_at)');
    await q('CREATE INDEX IF NOT EXISTS garment_events_booking ON garment_events (booking_id, created_at)');

    // ----- Invoices -----
    await q(`CREATE TABLE IF NOT EXISTS invoices (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
      location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
      invoice_number VARCHAR(40) NOT NULL UNIQUE,
      revision INTEGER NOT NULL DEFAULT 1,
      status VARCHAR(12) NOT NULL DEFAULT 'issued',
      supersedes_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
      source VARCHAR(20),
      tax_mode VARCHAR(12),
      issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      issued_by UUID REFERENCES users(id) ON DELETE SET NULL,
      subtotal DECIMAL(10,2) NOT NULL DEFAULT 0,
      discount DECIMAL(10,2) NOT NULL DEFAULT 0,
      delivery_fee DECIMAL(10,2) NOT NULL DEFAULT 0,
      taxable_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
      gst_rate DECIMAL(5,2) NOT NULL DEFAULT 0,
      cgst DECIMAL(10,2) NOT NULL DEFAULT 0,
      sgst DECIMAL(10,2) NOT NULL DEFAULT 0,
      igst DECIMAL(10,2) NOT NULL DEFAULT 0,
      tax_total DECIMAL(10,2) NOT NULL DEFAULT 0,
      round_off DECIMAL(10,2) NOT NULL DEFAULT 0,
      total DECIMAL(10,2) NOT NULL DEFAULT 0,
      total_garments INTEGER NOT NULL DEFAULT 0,
      lines JSONB NOT NULL DEFAULT '[]',
      seller JSONB,
      customer JSONB,
      meta JSONB,
      cancel_reason VARCHAR(255),
      cancelled_at TIMESTAMPTZ,
      cancelled_by UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await q("CREATE UNIQUE INDEX IF NOT EXISTS invoices_one_issued_per_booking ON invoices (booking_id) WHERE status = 'issued'");

    // ----- Payments ledger -----
    await q(`CREATE TABLE IF NOT EXISTS payments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      booking_id UUID REFERENCES bookings(id) ON DELETE RESTRICT,
      kind VARCHAR(10) NOT NULL DEFAULT 'payment',
      amount DECIMAL(10,2) NOT NULL CHECK (amount > 0),
      method VARCHAR(20) NOT NULL,
      source VARCHAR(20) NOT NULL,
      status VARCHAR(12) NOT NULL DEFAULT 'captured',
      reference VARCHAR(120),
      gateway_order_id VARCHAR(60),
      gateway_payment_id VARCHAR(60),
      collected_by UUID REFERENCES users(id) ON DELETE SET NULL,
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await q('CREATE UNIQUE INDEX IF NOT EXISTS payments_gateway_payment ON payments (gateway_payment_id, kind) WHERE gateway_payment_id IS NOT NULL');
    await q('CREATE INDEX IF NOT EXISTS payments_booking ON payments (booking_id)');
    // Existing paid orders become one ledger row each (refunded ones get the refund too)
    await q(`INSERT INTO payments (booking_id, kind, amount, method, source, status, note, created_at, updated_at)
      SELECT id, 'payment', total,
        CASE WHEN payment_method = 'cod' THEN 'cash' ELSE payment_method::text END,
        'legacy', 'captured', 'Recorded before the payments ledger', created_at, created_at
      FROM bookings b
      WHERE payment_status IN ('paid', 'refunded') AND total > 0
        AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = b.id)`);
    await q(`INSERT INTO payments (booking_id, kind, amount, method, source, status, note, created_at, updated_at)
      SELECT id, 'refund', total, 'wallet', 'legacy', 'captured', 'Refund recorded before the payments ledger', updated_at, updated_at
      FROM bookings b
      WHERE payment_status = 'refunded' AND total > 0
        AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = b.id AND p.kind = 'refund')`);

    await q(`CREATE TABLE IF NOT EXISTS payment_webhook_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      provider VARCHAR(20) NOT NULL,
      event_id VARCHAR(80) NOT NULL,
      event_type VARCHAR(60),
      payload JSONB,
      status VARCHAR(12) NOT NULL DEFAULT 'received',
      error VARCHAR(255),
      processed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (provider, event_id)
    )`);

    // ----- Settings -----
    await q(`CREATE TABLE IF NOT EXISTS invoice_settings (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      location_id UUID UNIQUE REFERENCES locations(id) ON DELETE CASCADE,
      settings JSONB NOT NULL DEFAULT '{}',
      updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await q('CREATE UNIQUE INDEX IF NOT EXISTS invoice_settings_one_global ON invoice_settings ((location_id IS NULL)) WHERE location_id IS NULL');

    await q(`CREATE TABLE IF NOT EXISTS integration_settings (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      provider VARCHAR(20) NOT NULL UNIQUE,
      enabled BOOLEAN NOT NULL DEFAULT false,
      environment VARCHAR(10) NOT NULL DEFAULT 'test',
      config JSONB NOT NULL DEFAULT '{}',
      secrets_enc TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'not_configured',
      last_verified_at TIMESTAMPTZ,
      last_error VARCHAR(255),
      updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);

    await q(`CREATE TABLE IF NOT EXISTS auth_audit_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      phone_masked VARCHAR(20),
      action VARCHAR(30) NOT NULL,
      outcome VARCHAR(20) NOT NULL,
      provider VARCHAR(20),
      ip VARCHAR(64),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await q('CREATE INDEX IF NOT EXISTS auth_audit_logs_created ON auth_audit_logs (created_at)');
  },

  async down(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q('DROP TABLE IF EXISTS auth_audit_logs');
    await q('DROP TABLE IF EXISTS integration_settings');
    await q('DROP TABLE IF EXISTS invoice_settings');
    await q('DROP TABLE IF EXISTS payment_webhook_events');
    await q('DROP TABLE IF EXISTS payments');
    await q('DROP TABLE IF EXISTS invoices');
    await q('DROP TABLE IF EXISTS garment_events');
    await q('DROP TABLE IF EXISTS booking_garments');
    await q('ALTER TABLE booking_events DROP COLUMN IF EXISTS details');
    await q(`ALTER TABLE booking_items DROP COLUMN IF EXISTS service_id, DROP COLUMN IF EXISTS pickup_quantity,
      DROP COLUMN IF EXISTS received_quantity, DROP COLUMN IF EXISTS receive_condition, DROP COLUMN IF EXISTS receive_note`);
    await q('DROP INDEX IF EXISTS bookings_offline_idempotency_key');
    await q(`ALTER TABLE bookings DROP COLUMN IF EXISTS amount_paid, DROP COLUMN IF EXISTS order_source,
      DROP COLUMN IF EXISTS received_at, DROP COLUMN IF EXISTS received_by_id, DROP COLUMN IF EXISTS verification_status,
      DROP COLUMN IF EXISTS pricing_status, DROP COLUMN IF EXISTS pricing_finalized_at`);
    await q('DROP TABLE IF EXISTS service_item_prices');
    await q('DROP TABLE IF EXISTS services');
  },
};
