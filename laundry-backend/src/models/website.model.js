const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

const id = { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true };

/** A page or blog article of our website. `draft` is what is being edited, `live` what visitors see. See services/website.service.js */
const WebsitePage = sequelize.define('WebsitePage', {
  id,
  path: { type: DataTypes.STRING(200), allowNull: false, unique: true },
  oldPaths: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'old_paths' },
  site: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'global' },
  kind: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'page' },
  translationKey: { type: DataTypes.STRING(80), allowNull: true, field: 'translation_key' },
  locked: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'sort_order' },
  draft: { type: DataTypes.JSONB, allowNull: false },
  live: { type: DataTypes.JSONB, allowNull: true },
  version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' },
  liveAt: { type: DataTypes.DATE, allowNull: true, field: 'live_at' },
}, { tableName: 'website_pages' });

const WebsiteSettings = sequelize.define('WebsiteSettings', {
  id: { type: DataTypes.INTEGER, primaryKey: true, defaultValue: 1 },
  data: { type: DataTypes.JSONB, allowNull: false },
}, { tableName: 'website_settings' });

/** A laundry that signed up on the website. trialCode: its trial store (laundry-trials); companyCode: the store it pays for, made by us. */
const WebsiteAccount = sequelize.define('WebsiteAccount', {
  id,
  name: { type: DataTypes.STRING(100), allowNull: false },
  laundry: { type: DataTypes.STRING(120), allowNull: false },
  country: { type: DataTypes.STRING(2), allowNull: false },
  region: { type: DataTypes.STRING(60), allowNull: true },
  phone: { type: DataTypes.STRING(20), allowNull: false },
  email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
  password: { type: DataTypes.STRING(100), allowNull: false },
  language: { type: DataTypes.STRING(2), allowNull: false, defaultValue: 'en' },
  trialEndsAt: { type: DataTypes.DATE, allowNull: false, field: 'trial_ends_at' },
  companyCode: { type: DataTypes.STRING(20), allowNull: true, field: 'company_code' },
  trialCode: { type: DataTypes.STRING(20), allowNull: true, unique: true, field: 'trial_code' },
  planAsked: { type: DataTypes.STRING(10), allowNull: true, field: 'plan_asked' },
  planAskedAt: { type: DataTypes.DATE, allowNull: true, field: 'plan_asked_at' },
  note: { type: DataTypes.TEXT, allowNull: true },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  lastLoginAt: { type: DataTypes.DATE, allowNull: true, field: 'last_login_at' },
  workspace: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
}, { tableName: 'website_accounts' });

const WebsitePending = sequelize.define('WebsitePending', {
  id,
  purpose: { type: DataTypes.STRING(10), allowNull: false },
  email: { type: DataTypes.STRING(254), allowNull: false },
  data: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  codeHash: { type: DataTypes.STRING(64), allowNull: false, field: 'code_hash' },
  tries: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  sends: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  sentAt: { type: DataTypes.DATE, allowNull: false, field: 'sent_at' },
  expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
}, { tableName: 'website_pending' });

const WebsiteSession = sequelize.define('WebsiteSession', {
  tokenHash: { type: DataTypes.STRING(64), primaryKey: true, field: 'token_hash' },
  accountId: { type: DataTypes.UUID, allowNull: false, field: 'account_id' },
  expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
}, { tableName: 'website_sessions' });

/** A laundry that asked for a demo. The choices are in services/website-demo.service.js */
const WebsiteDemo = sequelize.define('WebsiteDemo', {
  id,
  name: { type: DataTypes.STRING(100), allowNull: false },
  laundry: { type: DataTypes.STRING(120), allowNull: false },
  country: { type: DataTypes.STRING(2), allowNull: false },
  city: { type: DataTypes.STRING(80), allowNull: false },
  phone: { type: DataTypes.STRING(20), allowNull: false },
  email: { type: DataTypes.STRING(254), allowNull: true }, // confirmed with a code
  opens: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, // how often they opened the demo store
  openedAt: { type: DataTypes.DATE, allowNull: true, field: 'opened_at' },
  stores: { type: DataTypes.STRING(10), allowNull: false },
  orders: { type: DataTypes.STRING(10), allowNull: false },
  starts: { type: DataTypes.STRING(10), allowNull: false },
  language: { type: DataTypes.STRING(2), allowNull: false, defaultValue: 'en' },
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'new' },
  statusAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'status_at' },
  note: { type: DataTypes.TEXT, allowNull: true },
}, { tableName: 'website_demos' });

/** Someone who asked for their account to be deleted. See services/website-deletion.service.js */
const WebsiteDeletion = sequelize.define('WebsiteDeletion', {
  id,
  app: { type: DataTypes.STRING(80), allowNull: false },
  what: { type: DataTypes.STRING(10), allowNull: false },
  name: { type: DataTypes.STRING(100), allowNull: false },
  laundry: { type: DataTypes.STRING(120), allowNull: false },
  country: { type: DataTypes.STRING(2), allowNull: false },
  phone: { type: DataTypes.STRING(20), allowNull: false },
  email: { type: DataTypes.STRING(254), allowNull: true },
  details: { type: DataTypes.TEXT, allowNull: true },
  language: { type: DataTypes.STRING(2), allowNull: false, defaultValue: 'en' },
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'new' },
  statusAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'status_at' },
  note: { type: DataTypes.TEXT, allowNull: true },
}, { tableName: 'website_deletions' });

module.exports = { WebsiteDeletion, WebsiteDemo, WebsitePage, WebsiteSettings, WebsiteAccount, WebsitePending, WebsiteSession };
