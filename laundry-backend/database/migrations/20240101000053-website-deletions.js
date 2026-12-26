'use strict';

/** People who asked on our website for their account to be deleted (Super Admin → Website → Account deletion) */
module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    const now = { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') };
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable('website_deletions', {
        id: { type: DataTypes.UUID, primaryKey: true, defaultValue: Sequelize.literal('gen_random_uuid()') },
        app: { type: DataTypes.STRING(80), allowNull: false },
        what: { type: DataTypes.STRING(10), allowNull: false }, // account | data
        name: { type: DataTypes.STRING(100), allowNull: false },
        laundry: { type: DataTypes.STRING(120), allowNull: false },
        country: { type: DataTypes.STRING(2), allowNull: false },
        phone: { type: DataTypes.STRING(20), allowNull: false },
        email: { type: DataTypes.STRING(254), allowNull: true },
        details: { type: DataTypes.TEXT, allowNull: true },
        language: { type: DataTypes.STRING(2), allowNull: false, defaultValue: 'en' },
        status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'new' }, // new | checking | done | refused
        status_at: now,
        note: { type: DataTypes.TEXT, allowNull: true }, // ours
        created_at: now,
        updated_at: now,
      }, { transaction });
      await queryInterface.addIndex('website_deletions', ['status', 'created_at'], { transaction });
    });
  },
  down: (queryInterface) => queryInterface.dropTable('website_deletions'),
};
