'use strict';

/** The demo opens on the website after an email code: the confirmed email, and how often the demo was opened */
module.exports = {
  async up(queryInterface, { DataTypes }) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn('website_demos', 'email', { type: DataTypes.STRING(254), allowNull: true }, { transaction }); // null: asked before the email was needed
      await queryInterface.addColumn('website_demos', 'opens', { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, { transaction });
      await queryInterface.addColumn('website_demos', 'opened_at', { type: DataTypes.DATE, allowNull: true }, { transaction });
      await queryInterface.addIndex('website_demos', ['email'], { transaction });
    });
  },
  async down(queryInterface) {
    for (const column of ['email', 'opens', 'opened_at']) await queryInterface.removeColumn('website_demos', column);
  },
};
