const VendorSubscription = require('../models/vendor-subscription.model');
const SaasPlan = require('../models/saas-plan.model');
const Vendor = require('../models/vendor.model');
const { VendorBalance, PlatformFinanceSetting } = require('../models/finance.model');
const withdrawalService = require('./withdrawal.service');

const CADENCES = ['daily', 'weekly', 'monthly'];

// A stable key for the current cadence period, so the auto-opener is idempotent: at most one
// scheduled withdrawal per vendor per period (enforced via Withdrawal.idempotencyKey).
const periodKey = (cadence, date = new Date()) => {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  if (cadence === 'monthly') return `${y}-${m}`;
  if (cadence === 'weekly') {
    // ISO week number
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  }
  return `${y}-${m}-${String(date.getUTCDate()).padStart(2, '0')}`; // daily
};

/**
 * Open scheduled payout requests for vendors who are due per their plan's cadence. For each
 * active, non-internal subscription whose available balance clears the minimum, a withdrawal
 * REQUEST is opened (reserving the funds) with a per-period idempotency key — so re-running
 * the cycle in the same period is a no-op. The actual payout stays manual and gated
 * (mark-paid), exactly as before; this only queues the requests.
 *
 * @param {object} opts
 * @param {string} opts.actorId   super-admin running the cycle (recorded as requestedBy)
 * @param {string} [opts.cadence] restrict to one cadence; omit to run every vendor's own
 */
const runPayoutCycle = async ({ actorId, cadence = null } = {}) => {
  if (cadence && !CADENCES.includes(cadence)) {
    const err = new Error('Cadence must be daily, weekly or monthly'); err.statusCode = 422; throw err;
  }
  const settings = await PlatformFinanceSetting.findOne({ order: [['created_at', 'ASC']] });
  const settingsMin = settings ? Number(settings.minWithdrawalPaise) : 0;

  const subs = await VendorSubscription.findAll({
    where: { status: ['active', 'trialing'] },
    include: [
      { model: SaasPlan, as: 'plan', attributes: ['code', 'isInternal', 'payoutCadence', 'minPayoutPaise'] },
      { model: Vendor, as: 'vendor', attributes: ['id', 'name', 'status', 'isActive'] },
    ],
  });

  const opened = [];
  const skipped = [];
  for (const sub of subs) {
    const plan = sub.plan;
    const vendor = sub.vendor;
    const vCadence = sub.payoutCadenceSnapshot || plan?.payoutCadence || 'weekly';
    const reason = (r) => skipped.push({ vendorId: sub.vendorId, name: vendor?.name, reason: r });

    if (plan?.isInternal) { reason('internal plan'); continue; }
    if (!vendor || vendor.status !== 'active' || !vendor.isActive) { reason('vendor not active'); continue; }
    if (cadence && vCadence !== cadence) { reason(`cadence ${vCadence} != ${cadence}`); continue; }

    const balance = await VendorBalance.findOne({ where: { vendorId: sub.vendorId } });
    const available = balance ? Number(balance.availablePaise) : 0;
    const min = Math.max(Number(plan?.minPayoutPaise || 0), settingsMin, 1);
    if (available < min) { reason(`available ${available} < min ${min}`); continue; }

    const key = `cycle:${sub.vendorId}:${vCadence}:${periodKey(vCadence)}`;
    try {
      const { withdrawal, duplicate } = await withdrawalService.requestWithdrawal({
        vendorId: sub.vendorId,
        amountRupees: available / 100,
        requestedBy: actorId,
        idempotencyKey: key,
        note: `Auto payout cycle (${vCadence} ${periodKey(vCadence)})`,
      });
      if (duplicate) reason('already opened this period');
      else opened.push({ vendorId: sub.vendorId, name: vendor.name, withdrawalId: withdrawal.id, amountPaise: Number(withdrawal.amountPaise), cadence: vCadence });
    } catch (e) {
      reason(e.message);
    }
  }
  return { opened, skipped, counts: { opened: opened.length, skipped: skipped.length } };
};

module.exports = { periodKey, runPayoutCycle, CADENCES };
