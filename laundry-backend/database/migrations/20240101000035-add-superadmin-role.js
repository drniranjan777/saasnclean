'use strict';

/**
 * Super Admin: the platform account (separate login at /superadmin) that manages customer subscription plans
 * and subscriptions across all stores, OTP & SMS and integrations. The store admin ('admin') no longer does.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`ALTER TYPE "enum_users_role" ADD VALUE IF NOT EXISTS 'superadmin'`);
  },
  async down() {
    // Postgres can't drop an enum value; remove Super Admin accounts by hand if needed
  },
};
