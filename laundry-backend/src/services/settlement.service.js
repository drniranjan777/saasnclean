const { Op } = require('sequelize');
const { sequelize } = require('../config/db');
const { Booking } = require('../models/booking.model');
const { PromoCode } = require('../models/promocode.model');
const {
  CommissionRule, OrderSettlement, LedgerEntry, VendorBalance, PlatformFinanceSetting,
} = require('../models/finance.model');
const { toPaise, fromPaise } = require('../utils/money');
const { randomUUID } = require('crypto');

const finError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** The single platform finance settings row (created by the migration). */
const getSettings = async (transaction) => {
  const row = await PlatformFinanceSetting.findOne({ order: [['created_at', 'ASC']], transaction });
  if (!row) throw finError(500, 'Finance settings are not configured');
  return row;
};

/**
 * The commission that applies to a vendor right now: the vendor's own active rule if any,
 * else the platform-default active rule, else the settings default percent.
 */
const resolveCommission = async (vendorId, transaction) => {
  const now = new Date();
  const where = { isActive: true, effectiveFrom: { [Op.lte]: now } };
  const vendorRule = vendorId ? await CommissionRule.findOne({
    where: { ...where, vendorId }, order: [['effectiveFrom', 'DESC']], transaction,
  }) : null;
  if (vendorRule) return { ruleId: vendorRule.id, percent: Number(vendorRule.percent) };

  const platformRule = await CommissionRule.findOne({
    where: { ...where, vendorId: null }, order: [['effectiveFrom', 'DESC']], transaction,
  });
  if (platformRule) return { ruleId: platformRule.id, percent: Number(platformRule.percent) };

  const settings = await getSettings(transaction);
  return { ruleId: null, percent: Number(settings.defaultCommissionPercent) };
};

/** Lock (and create if missing) a vendor's balance row. */
const lockBalance = async (vendorId, transaction) => {
  const [row] = await VendorBalance.findOrCreate({
    where: { vendorId }, defaults: { vendorId }, transaction, lock: transaction.LOCK.UPDATE,
  });
  return row;
};

/** Post a balanced double-entry group (sum of signed paise must be zero). */
const postGroup = async (entries, { vendorId, bookingId = null, withdrawalId = null, entryType }, transaction) => {
  const sum = entries.reduce((s, e) => s + e.amountPaise, 0);
  if (sum !== 0) throw finError(500, `Ledger group does not balance (sum=${sum})`);
  const groupId = randomUUID();
  for (const e of entries) {
    await LedgerEntry.create({
      groupId, vendorId, bookingId, withdrawalId, account: e.account, amountPaise: e.amountPaise, entryType, note: e.note || null,
    }, { transaction });
  }
  return groupId;
};

/**
 * Settle one paid order: snapshot gross/discount/tax/commission/vendor-payable, post the
 * double-entry group and accrue the vendor's pending balance. Idempotent — one settlement
 * per order. Returns { settlement, created }.
 */
const settleOrder = async (booking, transaction) => {
  const existing = await OrderSettlement.findOne({ where: { bookingId: booking.id }, transaction });
  if (existing) return { settlement: existing, created: false };

  const collectedPaise = toPaise(booking.total); // what the customer actually paid
  if (!(collectedPaise > 0)) throw finError(422, 'Order has no billable amount to settle');
  if (booking.paymentStatus !== 'paid') throw finError(422, 'Order is not fully paid');

  // Attribution: a platform-funded (global) promo makes the vendor whole on the pre-discount
  // amount — gross = collected + discount — and the platform absorbs the discount as a cost.
  // A vendor-funded promo (or no promo) leaves gross at the collected total, unchanged.
  const discountPaise = toPaise(booking.discount);
  let discountFundedBy = 'none';
  let promoCostPaise = 0;
  let grossPaise = collectedPaise;
  if (discountPaise > 0 && booking.promoCodeId) {
    const promo = await PromoCode.findByPk(booking.promoCodeId, { attributes: ['vendorId'], transaction });
    if (promo && promo.vendorId == null) {
      discountFundedBy = 'platform';
      promoCostPaise = discountPaise;
      grossPaise = collectedPaise + discountPaise;
    } else if (promo) {
      discountFundedBy = 'vendor';
    }
  }

  const { ruleId, percent } = await resolveCommission(booking.vendorId, transaction);
  const commissionPaise = Math.round((grossPaise * percent) / 100);
  const feePaise = 0; // platform/delivery fee ownership is configurable; none applied yet
  const vendorPayablePaise = grossPaise - commissionPaise - feePaise;

  const settings = await getSettings(transaction);
  const availableAt = new Date(Date.now() + settings.holdDays * 24 * 60 * 60 * 1000);

  const settlement = await OrderSettlement.create({
    bookingId: booking.id, vendorId: booking.vendorId,
    grossPaise, discountPaise, taxPaise: toPaise(booking.gstAmount),
    commissionPaise, feePaise, vendorPayablePaise,
    commissionRuleId: ruleId, commissionPercent: percent, status: 'accrued', availableAt,
    discountFundedBy,
  }, { transaction });

  // Cash actually collected, plus the platform's promo funding (if any), fund the payout.
  const entries = [
    { account: 'cash_clearing', amountPaise: collectedPaise, note: 'Order paid' },
    { account: 'platform_commission', amountPaise: -commissionPaise },
    { account: 'vendor_payable', amountPaise: -vendorPayablePaise },
  ];
  if (promoCostPaise) entries.push({ account: 'platform_promo_cost', amountPaise: promoCostPaise, note: 'Platform-funded discount' });
  if (feePaise) entries.push({ account: 'platform_fee', amountPaise: -feePaise });
  await postGroup(entries, { vendorId: booking.vendorId, bookingId: booking.id, entryType: 'settlement' }, transaction);

  const balance = await lockBalance(booking.vendorId, transaction);
  balance.pendingPaise += vendorPayablePaise;
  await balance.save({ transaction });

  return { settlement, created: true };
};

/**
 * Accrue settlements for every fully-paid order that does not have one yet. Deliberate
 * run (admin-triggered), never automatic on a raw payment API call. Returns a count.
 */
const accrueUnsettled = async ({ limit = 500 } = {}) => {
  const settled = await OrderSettlement.findAll({ attributes: ['bookingId'] });
  const done = new Set(settled.map((s) => s.bookingId));
  const paid = await Booking.findAll({
    where: { paymentStatus: 'paid', total: { [Op.gt]: 0 }, vendorId: { [Op.ne]: null } },
    attributes: ['id'], limit: limit + done.size,
  });
  let created = 0;
  for (const row of paid) {
    if (done.has(row.id)) continue;
    if (created >= limit) break;
    // eslint-disable-next-line no-await-in-loop
    await sequelize.transaction(async (t) => {
      const booking = await Booking.findByPk(row.id, { lock: t.LOCK.UPDATE, transaction: t });
      if (!booking) return;
      const res = await settleOrder(booking, t);
      if (res.created) created += 1;
    });
  }
  return { created };
};

/** Move accrued settlements past their hold date from pending to available. */
const releaseMatured = async (now = new Date()) => {
  let released = 0;
  const due = await OrderSettlement.findAll({ where: { status: 'accrued', availableAt: { [Op.lte]: now } } });
  for (const s of due) {
    // eslint-disable-next-line no-await-in-loop
    await sequelize.transaction(async (t) => {
      const settlement = await OrderSettlement.findByPk(s.id, { lock: t.LOCK.UPDATE, transaction: t });
      if (!settlement || settlement.status !== 'accrued') return;
      const balance = await lockBalance(settlement.vendorId, t);
      balance.pendingPaise -= settlement.vendorPayablePaise;
      balance.availablePaise += settlement.vendorPayablePaise;
      await balance.save({ transaction: t });
      settlement.status = 'available';
      await settlement.save({ transaction: t });
      released += 1;
    });
  }
  return { released };
};

const balanceSummary = (balance) => ({
  pending: fromPaise(balance.pendingPaise),
  available: fromPaise(balance.availablePaise),
  reserved: fromPaise(balance.reservedPaise),
  paid: fromPaise(balance.paidPaise),
});

const getVendorBalance = async (vendorId) => {
  const [balance] = await VendorBalance.findOrCreate({ where: { vendorId }, defaults: { vendorId } });
  return balanceSummary(balance);
};

module.exports = {
  getSettings, resolveCommission, settleOrder, accrueUnsettled, releaseMatured,
  lockBalance, postGroup, balanceSummary, getVendorBalance, finError,
};
