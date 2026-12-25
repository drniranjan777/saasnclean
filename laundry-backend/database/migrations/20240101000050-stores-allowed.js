'use strict';

/**
 * How many open stores (locations) a business may have, set by us in the Super Admin. NULL: no limit, which is what every
 * business already running keeps.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('store_account', 'max_locations', { type: Sequelize.DataTypes.INTEGER, allowNull: true });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('store_account', 'max_locations');
  },
};
