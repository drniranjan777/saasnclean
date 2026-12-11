const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// Money is integer paise (BIGINT comes back from pg as a string; coerce to Number).
const paise = (field) => ({
  type: DataTypes.BIGINT,
  allowNull: false,
  defaultValue: 0,
  field,
  get() {
    const v = this.getDataValue(field.replace(/_([a-z])/g, (_, c) => c.toUpperCase()));
    return v === null || v === undefined ? v : Number(v);
  },
});

// A SaaS subscription tier a vendor (tenant) is put on — Swiggy/Zomato style. This is the
// PLATFORM's billing of vendors; it is NOT the customer wash-plan (subscription.model.js).
// `limits` gates usage (SA-3): { maxStores, maxStaff, maxPromos, maxOrdersPerMonth, ... }.
// `features` holds boolean/benefit flags. isInternal marks non-purchasable plans (e.g. the
// platform's own PLATFORM tier pinned to NCLEAN).
const SaasPlan = sequelize.define('SaasPlan', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  name: { type: DataTypes.STRING, allowNull: false },
  code: { type: DataTypes.STRING(24), allowNull: false, unique: true },
  priceMonthlyPaise: paise('price_monthly_paise'),
  priceYearlyPaise: paise('price_yearly_paise'),
  commissionPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'commission_percent' },
  trialDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'trial_days' },
  // Payout schedule for vendors on this plan. Stored as text (validated in the controller).
  payoutCadence: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'weekly', field: 'payout_cadence' },
  minPayoutPaise: paise('min_payout_paise'),
  limits: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  features: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  isPublic: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_public' },
  isInternal: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_internal' },
  sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'sort_order' },
}, {
  tableName: 'saas_plans',
  timestamps: true,
});

// The internal tier the platform's own vendor (NCLEAN) sits on: unlimited, zero extra commission.
SaasPlan.PLATFORM_CODE = 'PLATFORM';

module.exports = SaasPlan;
