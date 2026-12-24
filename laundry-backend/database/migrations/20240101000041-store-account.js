'use strict';

/**
 * The business's own account with us (not its customers' plans): its country, and its Monthly / Yearly subscription.
 *
 * A business that is already running starts with billing 'off': nothing changes for it, and nothing locks, until
 * the Super Admin starts its trial or its plan. New clients get their 7-day trial from scripts/new-client.js.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    const stamps = {
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') },
    };
    const id = { type: DataTypes.UUID, primaryKey: true, defaultValue: Sequelize.literal('gen_random_uuid()') };
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable('store_account', {
        id: { type: DataTypes.INTEGER, primaryKey: true, defaultValue: 1 },
        country: { type: DataTypes.STRING(2), allowNull: false, defaultValue: 'IN' },
        arabic_enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        billing: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'off' },
        on_trial: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        period: { type: DataTypes.STRING(10), allowNull: true },
        paid_until: { type: DataTypes.DATE, allowNull: true },
        ...stamps,
      }, { transaction });
      // One row only: this server is one business
      await queryInterface.sequelize.query('ALTER TABLE store_account ADD CONSTRAINT store_account_one_row CHECK (id = 1)', { transaction });
      await queryInterface.sequelize.query('INSERT INTO store_account (id) VALUES (1)', { transaction });

      await queryInterface.createTable('store_plans', {
        period: { type: DataTypes.STRING(10), primaryKey: true }, // monthly | yearly
        price: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
        currency: { type: DataTypes.STRING(3), allowNull: false },
        description: { type: DataTypes.STRING(300), allowNull: true },
        is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        ...stamps,
      }, { transaction });

      await queryInterface.createTable('store_plan_payments', {
        id,
        period: { type: DataTypes.STRING(10), allowNull: false },
        amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
        currency: { type: DataTypes.STRING(3), allowNull: false },
        source: { type: DataTypes.STRING(20), allowNull: false }, // razorpay | manual
        status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'created' }, // created | paid | expired
        environment: { type: DataTypes.STRING(10), allowNull: true },
        gateway_order_id: { type: DataTypes.STRING(80), allowNull: true, unique: true },
        gateway_payment_id: { type: DataTypes.STRING(80), allowNull: true, unique: true },
        period_from: { type: DataTypes.DATE, allowNull: true },
        period_to: { type: DataTypes.DATE, allowNull: true },
        paid_at: { type: DataTypes.DATE, allowNull: true },
        note: { type: DataTypes.STRING(300), allowNull: true },
        actor_id: { type: DataTypes.UUID, allowNull: true },
        ...stamps,
      }, { transaction });
      await queryInterface.addIndex('store_plan_payments', ['status', 'created_at'], { transaction });

      // Payments of the business's customers on a gateway's own page (Stripe, PayPal, PayTabs, Telr)
      await queryInterface.createTable('gateway_checkouts', {
        id,
        provider: { type: DataTypes.STRING(20), allowNull: false },
        environment: { type: DataTypes.STRING(10), allowNull: false },
        reference: { type: DataTypes.STRING(120), allowNull: true },
        gateway_payment_id: { type: DataTypes.STRING(120), allowNull: true },
        purpose: { type: DataTypes.STRING(20), allowNull: false }, // booking | wallet_recharge
        user_id: { type: DataTypes.UUID, allowNull: false },
        booking_id: { type: DataTypes.UUID, allowNull: true },
        amount: { type: DataTypes.INTEGER, allowNull: false }, // in the smallest unit (paise, fils, cents)
        currency: { type: DataTypes.STRING(3), allowNull: false },
        notes: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
        status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'open' }, // open | paid | failed | expired
        error: { type: DataTypes.STRING(255), allowNull: true },
        ...stamps,
      }, { transaction });
      await queryInterface.addIndex('gateway_checkouts', ['status', 'created_at'], { transaction });
      await queryInterface.addIndex('gateway_checkouts', ['user_id'], { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const t of ['gateway_checkouts', 'store_plan_payments', 'store_plans', 'store_account']) await queryInterface.dropTable(t, { transaction });
    });
  },
};
