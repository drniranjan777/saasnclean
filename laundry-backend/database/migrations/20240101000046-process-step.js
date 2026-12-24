'use strict';

/** The cleaning step of an order being cleaned (received, cleaning, ironing, packing), for orders without garment tags */
module.exports = {
  up: (queryInterface, Sequelize) => queryInterface.addColumn('bookings', 'process_step', { type: Sequelize.DataTypes.STRING(20), allowNull: true }),
  down: (queryInterface) => queryInterface.removeColumn('bookings', 'process_step'),
};
