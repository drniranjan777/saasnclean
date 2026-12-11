const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Which SaaS plan a vendor is on, and the state of that subscription. One row per vendor
// (vendorId unique). commissionPercentSnapshot / limitsSnapshot freeze the plan's terms at
// assignment time, so later edits to the plan don't silently change an existing vendor's
// deal until they are re-assigned. Distinct from the customer wash-plan (subscription.model.js).
const VendorSubscription = sequelize.define('VendorSubscription', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  vendorId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'vendor_id' },
  planId: { type: DataTypes.UUID, allowNull: false, field: 'plan_id' },
  status: {
    type: DataTypes.ENUM('trialing', 'active', 'past_due', 'suspended', 'cancelled'),
    allowNull: false,
    defaultValue: 'active',
  },
  billingCycle: {
    type: DataTypes.ENUM('monthly', 'yearly'),
    allowNull: false,
    defaultValue: 'monthly',
    field: 'billing_cycle',
  },
  startedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'started_at' },
  currentPeriodStart: { type: DataTypes.DATE, allowNull: true, field: 'current_period_start' },
  currentPeriodEnd: { type: DataTypes.DATE, allowNull: true, field: 'current_period_end' },
  trialEndsAt: { type: DataTypes.DATE, allowNull: true, field: 'trial_ends_at' },
  cancelAtPeriodEnd: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'cancel_at_period_end' },
  autoRenew: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'auto_renew' },
  commissionPercentSnapshot: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'commission_percent_snapshot' },
  limitsSnapshot: { type: DataTypes.JSONB, allowNull: false, defaultValue: {}, field: 'limits_snapshot' },
  payoutCadenceSnapshot: { type: DataTypes.STRING(10), allowNull: true, field: 'payout_cadence_snapshot' },
}, {
  tableName: 'vendor_subscriptions',
  timestamps: true,
});

module.exports = VendorSubscription;
