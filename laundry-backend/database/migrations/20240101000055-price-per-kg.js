'use strict';

/**
 * Items priced by weight.
 *   items.per_kg      the item's price is for 1 kg: the counter enters the weight
 *   kg, kg_rate       on an order's line and garment: the weight, and the price of 1 kg. price stays the amount for the
 *                     whole weight and the quantity 1, so every total works as before. NULL: not by weight
 * The defaults keep every item and order as they were.
 */
module.exports = {
  up: (queryInterface, Sequelize) => queryInterface.sequelize.transaction(async (transaction) => {
    const { BOOLEAN, DECIMAL } = Sequelize.DataTypes;
    await queryInterface.addColumn('items', 'per_kg', { type: BOOLEAN, allowNull: false, defaultValue: false }, { transaction });
    for (const table of ['booking_items', 'booking_garments']) {
      await queryInterface.addColumn(table, 'kg', { type: DECIMAL(8, 3), allowNull: true }, { transaction });
      await queryInterface.addColumn(table, 'kg_rate', { type: DECIMAL(10, 2), allowNull: true }, { transaction });
    }
  }),

  down: (queryInterface) => queryInterface.sequelize.transaction(async (transaction) => {
    for (const table of ['booking_items', 'booking_garments']) {
      await queryInterface.removeColumn(table, 'kg_rate', { transaction });
      await queryInterface.removeColumn(table, 'kg', { transaction });
    }
    await queryInterface.removeColumn('items', 'per_kg', { transaction });
  }),
};
