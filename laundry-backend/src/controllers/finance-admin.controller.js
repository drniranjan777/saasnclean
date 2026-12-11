const { Op } = require('sequelize');
const {
  CommissionRule, OrderSettlement, LedgerEntry, Withdrawal, PlatformFinanceSetting,
} = require('../models/finance.model');
const Vendor = require('../models/vendor.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid } = require('../utils/location-scope');
const { fromPaise } = require('../utils/money');
const { audit } = require('../services/audit.service');
const settlement = require('../services/settlement.service');
const withdrawalService = require('../services/withdrawal.service');
const payoutService = require('../services/payout.service');

const wrap = (res, next, fn) => fn().catch((e) => (e.statusCode ? sendError(res, e.statusCode, e.message) : next(e)));

// ===== Settings =====

const getSettings = async (req, res, next) => wrap(res, next, async () => {
  const s = await settlement.getSettings();
  return sendSuccess(res, 200, 'Finance settings', {
    defaultCommissionPercent: Number(s.defaultCommissionPercent),
    holdDays: s.holdDays,
    minWithdrawal: fromPaise(s.minWithdrawalPaise),
    reservePercent: Number(s.reservePercent),
    payoutsEnabled: s.payoutsEnabled,
  });
});

const updateSettings = async (req, res, next) => wrap(res, next, async () => {
  const s = await PlatformFinanceSetting.findOne({ order: [['created_at', 'ASC']] });
  const before = s.toJSON();
  const b = req.body;
  if (b.defaultCommissionPercent !== undefined) {
    const v = Number(b.defaultCommissionPercent);
    if (!(v >= 0 && v <= 100)) return sendError(res, 422, 'Commission must be 0–100');
    s.defaultCommissionPercent = v;
  }
  if (b.holdDays !== undefined) { const v = parseInt(b.holdDays, 10); if (!(v >= 0)) return sendError(res, 422, 'Hold days must be ≥ 0'); s.holdDays = v; }
  if (b.minWithdrawal !== undefined) { const v = Number(b.minWithdrawal); if (!(v >= 0)) return sendError(res, 422, 'Minimum withdrawal must be ≥ 0'); s.minWithdrawalPaise = Math.round(v * 100); }
  if (b.reservePercent !== undefined) { const v = Number(b.reservePercent); if (!(v >= 0 && v <= 100)) return sendError(res, 422, 'Reserve must be 0–100'); s.reservePercent = v; }
  if (b.payoutsEnabled !== undefined) s.payoutsEnabled = !!b.payoutsEnabled;
  await s.save();
  await audit(req, { action: 'finance.settings', entity: 'platform_finance_settings', before, after: s.toJSON() });
  return getSettings(req, res, next);
});

// ===== Commission rules =====

const listCommissionRules = async (req, res, next) => wrap(res, next, async () => {
  const where = {};
  if (isUuid(req.query.vendorId)) where.vendorId = req.query.vendorId;
  const rules = await CommissionRule.findAll({ where, order: [['created_at', 'DESC']] });
  return sendSuccess(res, 200, 'Commission rules', rules);
});

const createCommissionRule = async (req, res, next) => wrap(res, next, async () => {
  const percent = Number(req.body.percent);
  if (!(percent >= 0 && percent <= 100)) return sendError(res, 422, 'Commission must be 0–100');
  let vendorId = null;
  if (req.body.vendorId) {
    if (!isUuid(req.body.vendorId)) return sendError(res, 422, 'Invalid vendor');
    const vendor = await Vendor.findByPk(req.body.vendorId, { attributes: ['id'] });
    if (!vendor) return sendError(res, 404, 'Vendor not found');
    vendorId = vendor.id;
    // One active rule per vendor: retire the previous one.
    await CommissionRule.update({ isActive: false }, { where: { vendorId, isActive: true } });
  }
  const rule = await CommissionRule.create({ vendorId, percent, createdBy: req.user.id, note: req.body.note || null });
  await audit(req, { action: 'finance.commission_rule', entity: 'commission_rule', entityId: rule.id, after: rule.toJSON() });
  return sendSuccess(res, 201, 'Commission rule created', rule);
});

// ===== Settlement runs =====

const runSettlement = async (req, res, next) => wrap(res, next, async () => {
  const { created } = await settlement.accrueUnsettled({ limit: parseInt(req.body.limit, 10) || 500 });
  await audit(req, { action: 'finance.settlement_run', entity: 'order_settlements', after: { created } });
  return sendSuccess(res, 200, 'Settlement run complete', { settled: created });
});

const releaseMatured = async (req, res, next) => wrap(res, next, async () => {
  const { released } = await settlement.releaseMatured();
  return sendSuccess(res, 200, 'Matured settlements released', { released });
});

// ===== Reports =====

const listSettlements = async (req, res, next) => wrap(res, next, async () => {
  const where = {};
  if (isUuid(req.query.vendorId)) where.vendorId = req.query.vendorId;
  if (req.query.status) where.status = req.query.status;
  const rows = await OrderSettlement.findAll({ where, order: [['created_at', 'DESC']], limit: 500 });
  return sendSuccess(res, 200, 'Settlements', rows);
});

const getLedger = async (req, res, next) => wrap(res, next, async () => {
  const where = {};
  if (isUuid(req.query.vendorId)) where.vendorId = req.query.vendorId;
  if (req.query.account) where.account = req.query.account;
  const rows = await LedgerEntry.findAll({ where, order: [['created_at', 'DESC']], limit: 1000 });
  return sendSuccess(res, 200, 'Ledger', rows.map((r) => ({ ...r.toJSON(), amount: fromPaise(r.amountPaise) })));
});

const getVendorBalance = async (req, res, next) => wrap(res, next, async () => {
  if (!isUuid(req.query.vendorId)) return sendError(res, 422, 'vendorId is required');
  return sendSuccess(res, 200, 'Vendor balance', await settlement.getVendorBalance(req.query.vendorId));
});

// ===== Withdrawals =====

const listWithdrawals = async (req, res, next) => wrap(res, next, async () => {
  const where = {};
  if (isUuid(req.query.vendorId)) where.vendorId = req.query.vendorId;
  if (req.query.status) where.status = req.query.status;
  const rows = await Withdrawal.findAll({ where, order: [['created_at', 'DESC']], limit: 500 });
  return sendSuccess(res, 200, 'Withdrawals', rows);
});

const approveWithdrawal = async (req, res, next) => wrap(res, next, async () => {
  const w = await withdrawalService.approveWithdrawal({ id: req.params.id, approverId: req.user.id });
  await audit(req, { action: 'finance.withdrawal_approve', entity: 'withdrawal', entityId: w.id, after: w.toJSON() });
  return sendSuccess(res, 200, 'Withdrawal approved', w);
});

const rejectWithdrawal = async (req, res, next) => wrap(res, next, async () => {
  const w = await withdrawalService.rejectWithdrawal({ id: req.params.id, approverId: req.user.id, reason: req.body.reason });
  await audit(req, { action: 'finance.withdrawal_reject', entity: 'withdrawal', entityId: w.id, after: w.toJSON() });
  return sendSuccess(res, 200, 'Withdrawal rejected', w);
});

const markWithdrawalPaid = async (req, res, next) => wrap(res, next, async () => {
  const w = await withdrawalService.markPaid({ id: req.params.id, actorId: req.user.id, reference: req.body.reference });
  await audit(req, { action: 'finance.withdrawal_paid', entity: 'withdrawal', entityId: w.id, after: w.toJSON() });
  return sendSuccess(res, 200, 'Withdrawal marked paid', w);
});

const failWithdrawal = async (req, res, next) => wrap(res, next, async () => {
  const w = await withdrawalService.failWithdrawal({ id: req.params.id, reason: req.body.reason });
  return sendSuccess(res, 200, 'Withdrawal marked failed', w);
});

// ===== Transactions explorer (vendor-finance ledger) =====

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const getTransactions = async (req, res, next) => wrap(res, next, async () => {
  const where = {};
  if (isUuid(req.query.vendorId)) where.vendorId = req.query.vendorId;
  if (req.query.account) where.account = req.query.account;
  if (req.query.entryType) where.entryType = req.query.entryType;
  if (req.query.from || req.query.to) {
    where.created_at = {};
    if (req.query.from) where.created_at[Op.gte] = new Date(req.query.from);
    if (req.query.to) where.created_at[Op.lte] = new Date(`${req.query.to}T23:59:59.999Z`);
  }
  const limit = Math.min(parseInt(req.query.limit, 10) || 200, 1000);
  const offset = parseInt(req.query.offset, 10) || 0;

  const { rows, count } = await LedgerEntry.findAndCountAll({ where, order: [['created_at', 'DESC']], limit, offset });
  const data = rows.map((r) => ({ ...r.toJSON(), amount: fromPaise(r.amountPaise) }));

  if (req.query.format === 'csv') {
    const header = ['created_at', 'vendor_id', 'account', 'entry_type', 'amount', 'booking_id', 'withdrawal_id', 'note'];
    const lines = [header.join(',')];
    for (const r of data) {
      lines.push([r.created_at, r.vendorId, r.account, r.entryType, r.amount, r.bookingId, r.withdrawalId, r.note].map(csvCell).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="transactions.csv"');
    return res.send(lines.join('\n'));
  }
  return sendSuccess(res, 200, 'Transactions', { rows: data, total: count, limit, offset });
});

// ===== Scheduled payout cycle (manual trigger; auto-opens requests per cadence) =====

const runPayoutCycle = async (req, res, next) => wrap(res, next, async () => {
  const result = await payoutService.runPayoutCycle({ actorId: req.user.id, cadence: req.body.cadence || null });
  await audit(req, { action: 'finance.payout_cycle', entity: 'withdrawals', after: { cadence: req.body.cadence || 'all', ...result.counts } });
  return sendSuccess(res, 200, 'Payout cycle complete', result);
});

module.exports = {
  getSettings, updateSettings, listCommissionRules, createCommissionRule,
  runSettlement, releaseMatured, listSettlements, getLedger, getVendorBalance,
  listWithdrawals, approveWithdrawal, rejectWithdrawal, markWithdrawalPaid, failWithdrawal,
  getTransactions, runPayoutCycle,
};
