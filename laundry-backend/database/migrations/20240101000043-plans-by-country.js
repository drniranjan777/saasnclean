'use strict';

/**
 * What a store pays us differs by country: a Monthly and a Yearly plan for each, with the tax added on top. A store's
 * owner sees the plans of the store's own country.
 *
 * Plans already saved keep their price as the full price (no tax on top); each goes to the country of its currency.
 * India and the UAE get our prices where they have no plan yet. Change them in the Super Admin.
 */
const COUNTRY_OF = { INR: 'IN', AED: 'AE', SAR: 'SA', QAR: 'QA', USD: 'US', GBP: 'GB', CAD: 'CA', AUD: 'AU', SGD: 'SG' };
const PRICES = [['IN', 'monthly', 1500, 'INR', 18], ['IN', 'yearly', 14400, 'INR', 18], ['AE', 'monthly', 119, 'AED', 0], ['AE', 'yearly', 1199, 'AED', 0]];

module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql, replacements) => queryInterface.sequelize.query(sql, { transaction, replacements });
      await queryInterface.addColumn('store_plans', 'country', { type: DataTypes.STRING(2), allowNull: false, defaultValue: 'IN' }, { transaction });
      await queryInterface.addColumn('store_plans', 'tax_percent', { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 }, { transaction });
      await queryInterface.addColumn('store_plan_payments', 'tax', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 }, { transaction }); // part of amount
      for (const [currency, country] of Object.entries(COUNTRY_OF)) await run('UPDATE store_plans SET country = :country WHERE currency = :currency', { country, currency });
      await run('ALTER TABLE store_plans DROP CONSTRAINT store_plans_pkey');
      await run('ALTER TABLE store_plans ADD PRIMARY KEY (country, period)');
      for (const [country, period, price, currency, tax] of PRICES) {
        await run(`INSERT INTO store_plans (country, period, price, currency, tax_percent) VALUES (:country, :period, :price, :currency, :tax)
          ON CONFLICT (country, period) DO NOTHING`, { country, period, price, currency, tax });
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
      // One plan per period again: the store's own country's
      await run("DELETE FROM store_plans WHERE country <> COALESCE((SELECT country FROM store_account WHERE id = 1), 'IN')");
      await run('ALTER TABLE store_plans DROP CONSTRAINT store_plans_pkey');
      await queryInterface.removeColumn('store_plans', 'country', { transaction });
      await queryInterface.removeColumn('store_plans', 'tax_percent', { transaction });
      await queryInterface.removeColumn('store_plan_payments', 'tax', { transaction });
      await run('ALTER TABLE store_plans ADD PRIMARY KEY (period)');
    });
  },
};
