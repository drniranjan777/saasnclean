'use strict';

/**
 * pieces, on an order's line and garment billed by weight: how many clothes are in it (the bag is still one line with
 * one tag). NULL: not counted, or not by weight.
 */
const TABLES = ['booking_items', 'booking_garments'];

module.exports = {
  up: (queryInterface, Sequelize) => queryInterface.sequelize.transaction(async (transaction) => {
    for (const table of TABLES) await queryInterface.addColumn(table, 'pieces', { type: Sequelize.DataTypes.INTEGER, allowNull: true }, { transaction });
  }),

  down: (queryInterface) => queryInterface.sequelize.transaction(async (transaction) => {
    for (const table of TABLES) await queryInterface.removeColumn(table, 'pieces', { transaction });
  }),
};
