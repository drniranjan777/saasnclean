'use strict';

/** Laundries that asked for a demo on our website (Super Admin → Website → Demo requests) */
module.exports = {
  async up(queryInterface, Sequelize) {
    const { DataTypes } = Sequelize;
    const now = { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.literal('NOW()') };
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable('website_demos', {
        id: { type: DataTypes.UUID, primaryKey: true, defaultValue: Sequelize.literal('gen_random_uuid()') },
        name: { type: DataTypes.STRING(100), allowNull: false },
        laundry: { type: DataTypes.STRING(120), allowNull: false },
        country: { type: DataTypes.STRING(2), allowNull: false },
        city: { type: DataTypes.STRING(80), allowNull: false },
        phone: { type: DataTypes.STRING(20), allowNull: false },
        stores: { type: DataTypes.STRING(10), allowNull: false },
        orders: { type: DataTypes.STRING(10), allowNull: false }, // a day
        starts: { type: DataTypes.STRING(10), allowNull: false }, // when they want to start
        language: { type: DataTypes.STRING(2), allowNull: false, defaultValue: 'en' },
        status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'new' }, // new | called | demo | won | lost
        status_at: now,
        note: { type: DataTypes.TEXT, allowNull: true }, // ours
        created_at: now,
        updated_at: now,
      }, { transaction });
      await queryInterface.addIndex('website_demos', ['status', 'created_at'], { transaction });
    });
  },
  down: (queryInterface) => queryInterface.dropTable('website_demos'),
};
