'use strict';

/** When the pickup boy left to collect an app order ("Out for pickup"); empty until then */
module.exports = {
  up: (queryInterface, Sequelize) => queryInterface.addColumn('bookings', 'pickup_started_at', { type: Sequelize.DataTypes.DATE, allowNull: true }),
  down: (queryInterface) => queryInterface.removeColumn('bookings', 'pickup_started_at'),
};
