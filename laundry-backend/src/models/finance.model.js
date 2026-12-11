const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');

// BIGINT comes back from pg as a string; parse to Number (paise stay well within
// Number.MAX_SAFE_INTEGER for any realistic amount).
const paise = (field) => ({ type: DataTypes.BIGINT, allowNull: false, defaultValue: 0, field, get() { const v = this.getDataValue(toCamel(field)); return v === null || v === undefined ? v : Number(v); } });
const toCamel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

// Versioned commission. vendor_id null = the platform default.
const CommissionRule = sequelize.define('CommissionRule', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  vendorId: { type: DataTypes.UUID, allowNull: true, field: 'vendor_id' },
  percent: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
  effectiveFrom: { type: DataTypes.DATE, allowNull: false, field: 'effective_from', defaultValue: DataTypes.NOW },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
  note: { type: DataTypes.STRING, allowNull: true },
}, { tableName: 'commission_rules', timestamps: true });

const OrderSettlement = sequelize.define('OrderSettlement', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  bookingId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'booking_id' },
  vendorId: { type: DataTypes.UUID, allowNull: true, field: 'vendor_id' },
  grossPaise: paise('gross_paise'),
  discountPaise: paise('discount_paise'),
  taxPaise: paise('tax_paise'),
  commissionPaise: paise('commission_paise'),
  feePaise: paise('fee_paise'),
  vendorPayablePaise: paise('vendor_payable_paise'),
  commissionRuleId: { type: DataTypes.UUID, allowNull: true, field: 'commission_rule_id' },
  commissionPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'commission_percent' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'accrued' },
  availableAt: { type: DataTypes.DATE, allowNull: true, field: 'available_at' },
  // Who funded the order's discount: 'none' | 'vendor' | 'platform' (SA-5 attribution).
  discountFundedBy: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'none', field: 'discount_funded_by' },
}, { tableName: 'order_settlements', timestamps: true });

// Immutable: created, never updated or deleted in normal operation.
const LedgerEntry = sequelize.define('LedgerEntry', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  groupId: { type: DataTypes.UUID, allowNull: false, field: 'group_id' },
  vendorId: { type: DataTypes.UUID, allowNull: true, field: 'vendor_id' },
  bookingId: { type: DataTypes.UUID, allowNull: true, field: 'booking_id' },
  withdrawalId: { type: DataTypes.UUID, allowNull: true, field: 'withdrawal_id' },
  account: { type: DataTypes.STRING(30), allowNull: false },
  amountPaise: paise('amount_paise'),
  entryType: { type: DataTypes.STRING(20), allowNull: false, field: 'entry_type' },
  note: { type: DataTypes.STRING, allowNull: true },
}, { tableName: 'ledger_entries', timestamps: true, updatedAt: false, createdAt: 'created_at' });

const VendorBalance = sequelize.define('VendorBalance', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  vendorId: { type: DataTypes.UUID, allowNull: false, unique: true, field: 'vendor_id' },
  pendingPaise: paise('pending_paise'),
  availablePaise: paise('available_paise'),
  reservedPaise: paise('reserved_paise'),
  paidPaise: paise('paid_paise'),
}, { tableName: 'vendor_balances', timestamps: true });

const Withdrawal = sequelize.define('Withdrawal', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  vendorId: { type: DataTypes.UUID, allowNull: false, field: 'vendor_id' },
  amountPaise: paise('amount_paise'),
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'requested' },
  requestedBy: { type: DataTypes.UUID, allowNull: true, field: 'requested_by' },
  approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
  rejectedReason: { type: DataTypes.STRING, allowNull: true, field: 'rejected_reason' },
  idempotencyKey: { type: DataTypes.STRING(80), allowNull: true, unique: true, field: 'idempotency_key' },
  payoutReference: { type: DataTypes.STRING(120), allowNull: true, field: 'payout_reference' },
  note: { type: DataTypes.TEXT, allowNull: true },
}, { tableName: 'withdrawals', timestamps: true });

const PlatformFinanceSetting = sequelize.define('PlatformFinanceSetting', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  defaultCommissionPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 10, field: 'default_commission_percent' },
  holdDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 7, field: 'hold_days' },
  minWithdrawalPaise: paise('min_withdrawal_paise'),
  reservePercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0, field: 'reserve_percent' },
  payoutsEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'payouts_enabled' },
}, { tableName: 'platform_finance_settings', timestamps: true });

module.exports = {
  CommissionRule, OrderSettlement, LedgerEntry, VendorBalance, Withdrawal, PlatformFinanceSetting,
};
