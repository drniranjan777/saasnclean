'use strict';

/**
 * Our own website (ncleanpos.com): its pages, its settings, and the laundries that sign up on it for a trial.
 * Every client's database gets the tables, but they are used only on the server with WEBSITE_ENABLED=1.
 * The first pages are put in by scripts/setup-website.js.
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
      const create = (table, columns) => queryInterface.createTable(table, { ...columns, ...stamps }, { transaction });

      await create('website_pages', {
        id,
        path: { type: DataTypes.STRING(200), allowNull: false, unique: true },
        old_paths: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] }, // sent on to the new path
        site: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'global' }, // global | uae | uae-ar
        kind: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'page' }, // page | post
        translation_key: { type: DataTypes.STRING(80), allowNull: true }, // pages that say the same in another language
        locked: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // its address is used by the site itself
        sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        draft: { type: DataTypes.JSONB, allowNull: false },
        live: { type: DataTypes.JSONB, allowNull: true }, // null: not published
        version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
        published_at: { type: DataTypes.DATE, allowNull: true }, // the first time
        live_at: { type: DataTypes.DATE, allowNull: true }, // the last time
      });

      await create('website_settings', {
        id: { type: DataTypes.INTEGER, primaryKey: true, defaultValue: 1 },
        data: { type: DataTypes.JSONB, allowNull: false },
      });

      await create('website_accounts', {
        id,
        name: { type: DataTypes.STRING(100), allowNull: false },
        laundry: { type: DataTypes.STRING(120), allowNull: false },
        country: { type: DataTypes.STRING(2), allowNull: false },
        region: { type: DataTypes.STRING(60), allowNull: true },
        phone: { type: DataTypes.STRING(20), allowNull: false },
        email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
        password: { type: DataTypes.STRING(100), allowNull: false },
        language: { type: DataTypes.STRING(2), allowNull: false, defaultValue: 'en' },
        trial_ends_at: { type: DataTypes.DATE, allowNull: false },
        company_code: { type: DataTypes.STRING(20), allowNull: true }, // its store on stores.ncleanpos.com, once made
        plan_asked: { type: DataTypes.STRING(10), allowNull: true },
        plan_asked_at: { type: DataTypes.DATE, allowNull: true },
        note: { type: DataTypes.TEXT, allowNull: true }, // ours, never shown to them
        is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        last_login_at: { type: DataTypes.DATE, allowNull: true },
        workspace: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      });

      // A sign-up or a password change waiting for the code sent by email
      await create('website_pending', {
        id,
        purpose: { type: DataTypes.STRING(10), allowNull: false }, // signup | reset
        email: { type: DataTypes.STRING(254), allowNull: false },
        data: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
        code_hash: { type: DataTypes.STRING(64), allowNull: false },
        tries: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        sends: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
        sent_at: { type: DataTypes.DATE, allowNull: false },
        expires_at: { type: DataTypes.DATE, allowNull: false },
      });
      await queryInterface.addIndex('website_pending', ['expires_at'], { transaction });

      await create('website_sessions', {
        token_hash: { type: DataTypes.STRING(64), primaryKey: true },
        account_id: { type: DataTypes.UUID, allowNull: false, references: { model: 'website_accounts', key: 'id' }, onDelete: 'CASCADE' },
        expires_at: { type: DataTypes.DATE, allowNull: false },
      });
      await queryInterface.addIndex('website_sessions', ['account_id'], { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const t of ['website_sessions', 'website_pending', 'website_accounts', 'website_settings', 'website_pages']) await queryInterface.dropTable(t, { transaction });
    });
  },
};
