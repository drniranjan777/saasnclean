const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

const id = { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true };

/** The business's account with us: one row (id 1). See services/store-account.service.js */
const StoreAccount = sequelize.define('StoreAccount', {
  id: { type: DataTypes.INTEGER, primaryKey: true, defaultValue: 1 },
  country: { type: DataTypes.STRING(2), allowNull: false, defaultValue: 'IN' },
  arabicEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'arabic_enabled' },
  billing: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'off' }, // off: never locks | on
  onTrial: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'on_trial' },
  period: { type: DataTypes.STRING(10), allowNull: true }, // the plan last paid for: monthly, yearly or e.g. '3 months'
  paidUntil: { type: DataTypes.DATE, allowNull: true, field: 'paid_until' },
  maxLocations: { type: DataTypes.INTEGER, allowNull: true, field: 'max_locations' }, // open stores allowed; null: no limit
}, { tableName: 'store_account' });

/** What a business can buy: Monthly and Yearly, nothing else, at its own country's price */
const StorePlan = sequelize.define('StorePlan', {
  country: { type: DataTypes.STRING(2), primaryKey: true },
  period: { type: DataTypes.STRING(10), primaryKey: true },
  price: { type: DataTypes.DECIMAL(10, 2), allowNull: false }, // before tax
  taxPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'tax_percent' },
  currency: { type: DataTypes.STRING(3), allowNull: false },
  description: { type: DataTypes.STRING(300), allowNull: true },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
}, { tableName: 'store_plans' });

const StorePlanPayment = sequelize.define('StorePlanPayment', {
  id,
  period: { type: DataTypes.STRING(10), allowNull: false },
  amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false }, // all that was paid, tax included
  tax: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
  currency: { type: DataTypes.STRING(3), allowNull: false },
  source: { type: DataTypes.STRING(20), allowNull: false },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'created' },
  environment: { type: DataTypes.STRING(10), allowNull: true },
  gatewayOrderId: { type: DataTypes.STRING(80), allowNull: true, unique: true, field: 'gateway_order_id' },
  gatewayPaymentId: { type: DataTypes.STRING(80), allowNull: true, unique: true, field: 'gateway_payment_id' },
  periodFrom: { type: DataTypes.DATE, allowNull: true, field: 'period_from' },
  periodTo: { type: DataTypes.DATE, allowNull: true, field: 'period_to' },
  paidAt: { type: DataTypes.DATE, allowNull: true, field: 'paid_at' },
  note: { type: DataTypes.STRING(300), allowNull: true },
  actorId: { type: DataTypes.UUID, allowNull: true, field: 'actor_id' },
}, { tableName: 'store_plan_payments' });

/** A customer's payment on a gateway's own page. See services/gateway-checkout.service.js */
const GatewayCheckout = sequelize.define('GatewayCheckout', {
  id,
  provider: { type: DataTypes.STRING(20), allowNull: false },
  environment: { type: DataTypes.STRING(10), allowNull: false },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  gatewayPaymentId: { type: DataTypes.STRING(120), allowNull: true, field: 'gateway_payment_id' },
  purpose: { type: DataTypes.STRING(20), allowNull: false },
  userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
  bookingId: { type: DataTypes.UUID, allowNull: true, field: 'booking_id' },
  amount: { type: DataTypes.INTEGER, allowNull: false },
  currency: { type: DataTypes.STRING(3), allowNull: false },
  notes: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'open' },
  error: { type: DataTypes.STRING(255), allowNull: true },
}, { tableName: 'gateway_checkouts' });

module.exports = { StoreAccount, StorePlan, StorePlanPayment, GatewayCheckout };
