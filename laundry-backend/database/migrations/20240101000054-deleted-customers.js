'use strict';

/** When a customer deleted their account (services/account-deletion.service.js). The row stays, without their details, for their orders and payments. */
module.exports = {
  up: (queryInterface, Sequelize) => queryInterface.addColumn('users', 'deleted_at', { type: Sequelize.DATE, allowNull: true }),
  down: (queryInterface) => queryInterface.removeColumn('users', 'deleted_at'),
};
