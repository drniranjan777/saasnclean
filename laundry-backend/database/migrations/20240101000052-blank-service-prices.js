'use strict';

/**
 * A service price can be blank: nobody has set it yet, so the item can't be billed with that service. The blank says it
 * by itself; price_set (051) is no longer read, and stays only so that the version before this one can be put back.
 */
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query('ALTER TABLE service_item_prices ALTER COLUMN price DROP NOT NULL', { transaction });
    await queryInterface.sequelize.query('UPDATE service_item_prices SET price = NULL WHERE NOT price_set', { transaction });
  }),

  down: (queryInterface) => queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query('UPDATE service_item_prices SET price_set = (price IS NOT NULL), price = COALESCE(price, 0)', { transaction });
    await queryInterface.sequelize.query('ALTER TABLE service_item_prices ALTER COLUMN price SET NOT NULL', { transaction });
  }),
};
