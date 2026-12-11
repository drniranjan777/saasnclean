const { Op, fn, col } = require('sequelize');
const Vendor = require('../models/vendor.model');
const { OrderSettlement, LedgerEntry, VendorBalance, Withdrawal } = require('../models/finance.model');
const VendorSubscription = require('../models/vendor-subscription.model');
const SaasPlan = require('../models/saas-plan.model');
const { sendSuccess, sendError } = require('../utils/response');

const num = (v) => Number(v || 0);

// Monthly-normalised subscription value (paise): yearly plans spread over 12 months.
const monthlyValue = (sub) => {
  const p = sub.plan;
  if (!p || p.isInternal) return 0;
  return sub.billingCycle === 'yearly' ? Math.round(num(p.priceYearlyPaise) / 12) : num(p.priceMonthlyPaise);
};

/** GET /admin/platform/reports/overview — platform-wide KPIs. */
const getOverview = async (req, res, next) => {
  try {
    const now = new Date();
    const since30 = new Date(now.getTime() - 30 * 86400000);

    const [vendorRows, settleAll, settle30, offerCost, balances, pendingW, subs] = await Promise.all([
      Vendor.findAll({ attributes: ['status', [fn('COUNT', col('id')), 'n']], group: ['status'], raw: true }),
      OrderSettlement.findOne({ attributes: [[fn('COALESCE', fn('SUM', col('gross_paise')), 0), 'gross'], [fn('COALESCE', fn('SUM', col('commission_paise')), 0), 'commission'], [fn('COUNT', col('id')), 'orders']], raw: true }),
      OrderSettlement.findOne({ where: { created_at: { [Op.gte]: since30 } }, attributes: [[fn('COALESCE', fn('SUM', col('gross_paise')), 0), 'gross']], raw: true }),
      LedgerEntry.findOne({ where: { account: 'platform_promo_cost' }, attributes: [[fn('COALESCE', fn('SUM', col('amount_paise')), 0), 'cost']], raw: true }),
      VendorBalance.findOne({ attributes: [[fn('COALESCE', fn('SUM', col('pending_paise')), 0), 'pending'], [fn('COALESCE', fn('SUM', col('available_paise')), 0), 'available'], [fn('COALESCE', fn('SUM', col('reserved_paise')), 0), 'reserved'], [fn('COALESCE', fn('SUM', col('paid_paise')), 0), 'paid']], raw: true }),
      Withdrawal.findOne({ where: { status: ['reserved', 'approved'] }, attributes: [[fn('COUNT', col('id')), 'n'], [fn('COALESCE', fn('SUM', col('amount_paise')), 0), 'amt']], raw: true }),
      VendorSubscription.findAll({ where: { status: 'active' }, include: [{ model: SaasPlan, as: 'plan', attributes: ['priceMonthlyPaise', 'priceYearlyPaise', 'isInternal'] }] }),
    ]);

    const vendors = { total: 0, active: 0, pending: 0, suspended: 0 };
    for (const r of vendorRows) { vendors[r.status] = num(r.n); vendors.total += num(r.n); }

    const mrrPaise = subs.reduce((s, sub) => s + monthlyValue(sub), 0);
    const payingCount = subs.filter((sub) => monthlyValue(sub) > 0).length;

    // Top vendors by GMV
    const topRows = await OrderSettlement.findAll({
      attributes: ['vendorId', [fn('SUM', col('gross_paise')), 'gross'], [fn('SUM', col('commission_paise')), 'commission'], [fn('COUNT', col('id')), 'orders']],
      group: ['vendorId'], order: [[fn('SUM', col('gross_paise')), 'DESC']], limit: 5, raw: true,
    });
    const topIds = topRows.map((r) => r.vendorId).filter(Boolean);
    const topVendors = await Vendor.findAll({ where: { id: topIds }, attributes: ['id', 'name'] });
    const nameOf = Object.fromEntries(topVendors.map((v) => [v.id, v.name]));

    return sendSuccess(res, 200, 'Platform overview', {
      vendors,
      gmv: { allTimePaise: num(settleAll.gross), last30Paise: num(settle30.gross), orders: num(settleAll.orders) },
      commissionEarnedPaise: num(settleAll.commission),
      offerCostPaise: num(offerCost.cost),
      payouts: {
        outstandingPaise: num(balances?.pending) + num(balances?.available) + num(balances?.reserved),
        paidPaise: num(balances?.paid),
        pendingCount: num(pendingW?.n), pendingPaise: num(pendingW?.amt),
      },
      subscriptions: { payingCount, mrrPaise, arrPaise: mrrPaise * 12 },
      topVendors: topRows.map((r) => ({ vendorId: r.vendorId, name: nameOf[r.vendorId] || '—', gmvPaise: num(r.gross), commissionPaise: num(r.commission), orders: num(r.orders) })),
    });
  } catch (error) {
    next(error);
  }
};

const csvCell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** GET /admin/platform/reports/vendors?from&to&format=csv — per-vendor revenue/commission/payout. */
const getVendorReport = async (req, res, next) => {
  try {
    const where = {};
    if (req.query.from || req.query.to) {
      where.created_at = {};
      if (req.query.from) where.created_at[Op.gte] = new Date(req.query.from);
      if (req.query.to) where.created_at[Op.lte] = new Date(`${req.query.to}T23:59:59.999Z`);
    }
    const rows = await OrderSettlement.findAll({
      where,
      attributes: ['vendorId',
        [fn('COUNT', col('id')), 'orders'],
        [fn('COALESCE', fn('SUM', col('gross_paise')), 0), 'gross'],
        [fn('COALESCE', fn('SUM', col('discount_paise')), 0), 'discount'],
        [fn('COALESCE', fn('SUM', col('commission_paise')), 0), 'commission'],
        [fn('COALESCE', fn('SUM', col('vendor_payable_paise')), 0), 'payable']],
      group: ['vendorId'], order: [[fn('SUM', col('gross_paise')), 'DESC']], raw: true,
    });
    const vendors = await Vendor.findAll({ attributes: ['id', 'name', 'code'] });
    const vmap = Object.fromEntries(vendors.map((v) => [v.id, v]));
    const data = rows.map((r) => ({
      vendorId: r.vendorId, name: vmap[r.vendorId]?.name || '—', code: vmap[r.vendorId]?.code || '',
      orders: num(r.orders), grossPaise: num(r.gross), discountPaise: num(r.discount),
      commissionPaise: num(r.commission), vendorPayablePaise: num(r.payable),
    }));

    if (req.query.format === 'csv') {
      const header = ['vendor', 'code', 'orders', 'gross', 'discount', 'commission', 'vendor_payable'];
      const lines = [header.join(',')];
      for (const r of data) lines.push([r.name, r.code, r.orders, r.grossPaise / 100, r.discountPaise / 100, r.commissionPaise / 100, r.vendorPayablePaise / 100].map(csvCell).join(','));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="vendor-report.csv"');
      return res.send(lines.join('\n'));
    }

    const totals = data.reduce((t, r) => ({
      orders: t.orders + r.orders, grossPaise: t.grossPaise + r.grossPaise, discountPaise: t.discountPaise + r.discountPaise,
      commissionPaise: t.commissionPaise + r.commissionPaise, vendorPayablePaise: t.vendorPayablePaise + r.vendorPayablePaise,
    }), { orders: 0, grossPaise: 0, discountPaise: 0, commissionPaise: 0, vendorPayablePaise: 0 });

    return sendSuccess(res, 200, 'Vendor report', { from: req.query.from || null, to: req.query.to || null, rows: data, totals });
  } catch (error) {
    next(error);
  }
};

module.exports = { getOverview, getVendorReport };
