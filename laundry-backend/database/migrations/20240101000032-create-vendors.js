'use strict';

// Marketplace foundation (Phase 1, additive only).
//
// Introduces a "vendor" (tenant): the business that owns one or more stores
// (locations), their staff and their orders. Every existing store, staff member
// and order is mapped to a single default vendor ("NClean"), so nothing changes
// for the current apps or admin panel — the platform simply gains a tenant layer
// it can scope by from here on.
//
// All columns are nullable (matching the location rollout in migration 021), so
// existing code and tests that create rows without a vendor keep working; the ORM
// fills in the default vendor on new stores/orders. Rollback drops only what this
// migration added (restoring the pre-change dump is the complete rollback).
module.exports = {
  async up(queryInterface, Sequelize) {
    const timestamps = {
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    };

    // 1. The vendors (tenants) table.
    await queryInterface.createTable('vendors', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      name: { type: Sequelize.STRING, allowNull: false },
      // Short unique code, e.g. "NCLEAN". Used for scoping and display.
      code: { type: Sequelize.STRING(16), allowNull: false, unique: true },
      legal_name: { type: Sequelize.STRING, allowNull: true },
      email: { type: Sequelize.STRING, allowNull: true },
      phone: { type: Sequelize.STRING, allowNull: true },
      // active | pending (onboarding / approval) | suspended (no new bookings; see Phase 4)
      status: { type: Sequelize.ENUM('active', 'pending', 'suspended'), allowNull: false, defaultValue: 'active' },
      // Platform commission on this vendor's orders (percent). null = use the platform default (set in Phase 4).
      commission_percent: { type: Sequelize.DECIMAL(5, 2), allowNull: true },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      ...timestamps,
    });

    // 2. Tenant key on stores, staff and orders. Nullable + indexed; the FK keeps
    //    a store/order from pointing at a vendor that does not exist.
    await queryInterface.addColumn('locations', 'vendor_id', {
      type: Sequelize.UUID, allowNull: true,
      references: { model: 'vendors', key: 'id' }, onDelete: 'RESTRICT',
    });
    await queryInterface.addIndex('locations', ['vendor_id']);

    await queryInterface.addColumn('users', 'vendor_id', {
      type: Sequelize.UUID, allowNull: true,
      references: { model: 'vendors', key: 'id' }, onDelete: 'SET NULL',
    });
    await queryInterface.addIndex('users', ['vendor_id']);

    await queryInterface.addColumn('bookings', 'vendor_id', {
      type: Sequelize.UUID, allowNull: true,
      references: { model: 'vendors', key: 'id' }, onDelete: 'SET NULL',
    });
    await queryInterface.addIndex('bookings', ['vendor_id']);

    // 3. New login role for a vendor owner (platform admin stays 'admin', branch
    //    staff stay 'manager'). Postgres keeps enum values forever; this is a no-op
    //    if it already exists. Not used inside this migration (added for later use).
    await queryInterface.sequelize.query(`ALTER TYPE "enum_users_role" ADD VALUE IF NOT EXISTS 'vendor'`);

    // 4. The existing business becomes the default vendor. Its name/contact come from
    //    GST settings when available, so the default vendor reads naturally in the UI.
    const [[gst]] = await queryInterface.sequelize.query('SELECT * FROM gst_settings ORDER BY created_at LIMIT 1');
    const [[vendor]] = await queryInterface.sequelize.query(`
      INSERT INTO vendors (id, name, code, legal_name, email, phone, status, is_active, sort_order, created_at, updated_at)
      VALUES (gen_random_uuid(), :name, 'NCLEAN', :legal, :email, :phone, 'active', true, 0, NOW(), NOW())
      RETURNING id
    `, {
      replacements: {
        name: gst?.business_name || 'NClean',
        legal: gst?.business_name || null,
        email: gst?.business_email || null,
        phone: gst?.business_phone || null,
      },
    });

    const replacements = { id: vendor.id };
    // 5. Map every existing store, order and staff account to the default vendor.
    await queryInterface.sequelize.query('UPDATE locations SET vendor_id = :id', { replacements });
    await queryInterface.sequelize.query(
      'UPDATE bookings b SET vendor_id = l.vendor_id FROM locations l WHERE b.location_id = l.id',
    );
    await queryInterface.sequelize.query(
      `UPDATE users SET vendor_id = :id WHERE role IN ('manager', 'driver')`, { replacements },
    );
  },

  async down(queryInterface) {
    // Postgres can't drop the enum value 'vendor'; switch off any such accounts instead.
    await queryInterface.sequelize.query(`UPDATE users SET role = 'customer', is_active = false WHERE role = 'vendor'`);
    await queryInterface.removeColumn('bookings', 'vendor_id');
    await queryInterface.removeColumn('users', 'vendor_id');
    await queryInterface.removeColumn('locations', 'vendor_id');
    await queryInterface.dropTable('vendors');
    // Drop the enum type the vendors.status column created, so a re-run is clean.
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_vendors_status"');
  },
};
