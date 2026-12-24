'use strict';

/**
 * Store staff levels under a branch: Counter Staff (front desk) and Workshop Staff (processing only), next to the
 * Branch Manager. Like a manager they are tied to one store (users.location_id). What each may do is in
 * src/utils/roles.js and the routes.
 *
 * ALTER TYPE ... ADD VALUE can't run inside the transaction that then uses the value, so these are bare queries and
 * this migration inserts no rows (staff accounts are made on the Team page).
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`ALTER TYPE "enum_users_role" ADD VALUE IF NOT EXISTS 'counter_staff'`);
    await queryInterface.sequelize.query(`ALTER TYPE "enum_users_role" ADD VALUE IF NOT EXISTS 'workshop_staff'`);
  },
  async down() {
    // Postgres can't drop an enum value; deactivate or change the role of such accounts by hand if needed
  },
};
