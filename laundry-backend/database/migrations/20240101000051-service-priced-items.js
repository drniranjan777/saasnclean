'use strict';

/**
 * Items priced by the service alone, and names in Arabic.
 *   name_ar              the name in Arabic, shown in an Arabic panel and printed beside the other one. NULL: none
 *   service_prices_only  the item has no price of its own: each service has one, and until it is set the item can't be billed
 *   price_set            false: nobody has given this item and service a price yet (the 0.00 on the row is not a price)
 * The defaults keep every item, service and price as they were.
 */
module.exports = {
  up: (queryInterface, Sequelize) => queryInterface.sequelize.transaction(async (transaction) => {
    const { STRING, BOOLEAN } = Sequelize.DataTypes;
    await queryInterface.addColumn('services', 'name_ar', { type: STRING(80), allowNull: true }, { transaction });
    await queryInterface.addColumn('items', 'name_ar', { type: STRING(120), allowNull: true }, { transaction });
    await queryInterface.addColumn('items', 'service_prices_only', { type: BOOLEAN, allowNull: false, defaultValue: false }, { transaction });
    await queryInterface.addColumn('service_item_prices', 'price_set', { type: BOOLEAN, allowNull: false, defaultValue: true }, { transaction });
  }),

  down: (queryInterface) => queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.removeColumn('service_item_prices', 'price_set', { transaction });
    await queryInterface.removeColumn('items', 'service_prices_only', { transaction });
    await queryInterface.removeColumn('items', 'name_ar', { transaction });
    await queryInterface.removeColumn('services', 'name_ar', { transaction });
  }),
};
