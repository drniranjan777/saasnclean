'use strict';

/** The Company Code of a website sign-up's trial store (laundry-trials). company_code stays the store it pays for. */
module.exports = {
  up: (queryInterface, Sequelize) => queryInterface.addColumn('website_accounts', 'trial_code', { type: Sequelize.DataTypes.STRING(20), allowNull: true, unique: true }),
  down: (queryInterface) => queryInterface.removeColumn('website_accounts', 'trial_code'),
};
