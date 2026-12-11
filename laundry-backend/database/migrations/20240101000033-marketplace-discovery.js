'use strict';

// Marketplace Phase 2 (additive only): storefront + discovery.
//
// Gives each store (location) the fields a marketplace needs — coordinates and a
// service radius for distance/nearby ranking, branding (logo, banner, description),
// opening hours, and a sponsored-placement flag. Adds vendor scoping to coupons
// (null vendor = a global NClean code), a store-favourites table, and a single-row
// marketplace-settings table holding the configurable ranking weights.
//
// Nothing here changes existing behaviour: every column is nullable or defaulted,
// the current pincode→store checkout flow is untouched, and existing (global)
// coupons keep working.
module.exports = {
  async up(queryInterface, Sequelize) {
    const timestamps = {
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    };

    // 1. Storefront / discovery fields on each store.
    await queryInterface.addColumn('locations', 'latitude', { type: Sequelize.DECIMAL(10, 7), allowNull: true });
    await queryInterface.addColumn('locations', 'longitude', { type: Sequelize.DECIMAL(10, 7), allowNull: true });
    // Radius (km) the store serves around its coordinates; null = no distance limit.
    await queryInterface.addColumn('locations', 'service_radius_km', { type: Sequelize.DECIMAL(6, 2), allowNull: true });
    await queryInterface.addColumn('locations', 'logo_url', { type: Sequelize.STRING, allowNull: true });
    await queryInterface.addColumn('locations', 'banner_url', { type: Sequelize.STRING, allowNull: true });
    await queryInterface.addColumn('locations', 'description', { type: Sequelize.TEXT, allowNull: true });
    // Opening hours: { mon: { open: "09:00", close: "21:00" }, ... }; null = always shown as hours unknown.
    await queryInterface.addColumn('locations', 'hours', { type: Sequelize.JSONB, allowNull: true });
    // Paid placement. Labelled in the UI; billing/eligibility is a later phase.
    await queryInterface.addColumn('locations', 'is_sponsored', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    await queryInterface.addColumn('locations', 'sponsored_until', { type: Sequelize.DATE, allowNull: true });

    // 2. Vendor scoping on coupons. null = global NClean code (applies to any vendor).
    await queryInterface.addColumn('promo_codes', 'vendor_id', {
      type: Sequelize.UUID, allowNull: true,
      references: { model: 'vendors', key: 'id' }, onDelete: 'SET NULL',
    });
    await queryInterface.addIndex('promo_codes', ['vendor_id']);

    // 3. Favourited stores (separate from the existing item favourites).
    await queryInterface.createTable('favorite_stores', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      user_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'CASCADE' },
      location_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'locations', key: 'id' }, onDelete: 'CASCADE' },
      ...timestamps,
    });
    await queryInterface.addIndex('favorite_stores', ['user_id', 'location_id'], { unique: true });

    // 4. Configurable ranking weights (single row). Not hard-coded.
    await queryInterface.createTable('marketplace_settings', {
      id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true },
      ranking_weights: { type: Sequelize.JSONB, allowNull: false },
      ...timestamps,
    });
    await queryInterface.sequelize.query(`
      INSERT INTO marketplace_settings (id, ranking_weights, created_at, updated_at)
      VALUES (gen_random_uuid(), :weights, NOW(), NOW())
    `, {
      replacements: {
        weights: JSON.stringify({
          distance: 0.45,      // nearer stores rank higher
          rating: 0.30,        // verified rating quality (Bayesian-smoothed)
          reliability: 0.25,   // fulfilment reliability (completed / total)
          sponsoredBoost: 0.15, // added to a labelled sponsored store's score
          minReviewsForFullWeight: 5, // Bayesian prior count
        }),
      },
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('marketplace_settings');
    await queryInterface.dropTable('favorite_stores');
    await queryInterface.removeColumn('promo_codes', 'vendor_id');
    for (const col of ['latitude', 'longitude', 'service_radius_km', 'logo_url', 'banner_url', 'description', 'hours', 'is_sponsored', 'sponsored_until']) {
      await queryInterface.removeColumn('locations', col);
    }
  },
};
