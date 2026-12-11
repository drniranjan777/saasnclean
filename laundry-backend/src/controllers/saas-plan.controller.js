const { sequelize } = require('../config/db');
const SaasPlan = require('../models/saas-plan.model');
const VendorSubscription = require('../models/vendor-subscription.model');
const Vendor = require('../models/vendor.model');
const { CommissionRule } = require('../models/finance.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid } = require('../utils/location-scope');
const { audit } = require('../services/audit.service');

const CODE_PATTERN = /^[A-Z0-9_]{2,24}$/;
const LIMIT_KEYS = ['maxStores', 'maxStaff', 'maxPromos', 'maxOrdersPerMonth'];
const CYCLES = ['monthly', 'yearly'];
const CADENCES = ['daily', 'weekly', 'monthly'];

const intOrNull = (v) => (v === null || v === undefined || v === '' ? null : Math.max(0, parseInt(v, 10) || 0));
const paiseOrZero = (v) => (v === null || v === undefined || v === '' ? 0 : Math.max(0, Math.round(Number(v))));

// Keep only known limit keys; a null value means "unlimited".
const cleanLimits = (raw) => {
  const out = {};
  if (raw && typeof raw === 'object') {
    for (const k of LIMIT_KEYS) {
      if (k in raw) out[k] = intOrNull(raw[k]);
    }
  }
  return out;
};
const cleanFeatures = (raw) => {
  const out = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) out[k] = typeof v === 'boolean' ? v : !!v;
  }
  return out;
};

const addPeriod = (from, cycle) => {
  const d = new Date(from);
  if (cycle === 'yearly') d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d;
};

// ===== Plan CRUD =====

/** GET /admin/platform/plans — all plans with a count of subscribed vendors */
const getPlans = async (req, res, next) => {
  try {
    const plans = await SaasPlan.findAll({ order: [['sortOrder', 'ASC'], ['priceMonthlyPaise', 'ASC']] });
    const counts = await VendorSubscription.findAll({
      attributes: ['planId', [sequelize.fn('COUNT', sequelize.col('id')), 'n']],
      group: ['planId'], raw: true,
    });
    const byPlan = Object.fromEntries(counts.map((c) => [c.planId, Number(c.n)]));
    return sendSuccess(res, 200, 'Plans fetched', plans.map((p) => ({ ...p.toJSON(), vendorCount: byPlan[p.id] || 0 })));
  } catch (error) {
    next(error);
  }
};

const validatePlanBody = (body, res) => {
  if (body.commissionPercent !== undefined) {
    const c = Number(body.commissionPercent);
    if (!(c >= 0 && c <= 100)) { sendError(res, 422, 'Commission must be between 0 and 100'); return false; }
  }
  if (body.trialDays !== undefined && !(parseInt(body.trialDays, 10) >= 0)) {
    sendError(res, 422, 'Trial days must be 0 or more'); return false;
  }
  if (body.payoutCadence !== undefined && !CADENCES.includes(body.payoutCadence)) {
    sendError(res, 422, 'Payout cadence must be daily, weekly or monthly'); return false;
  }
  return true;
};

/** POST /admin/platform/plans — create a plan */
const createPlan = async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const code = String(req.body.code || '').trim().toUpperCase();
    if (!name) return sendError(res, 422, 'Plan name is required');
    if (!CODE_PATTERN.test(code)) return sendError(res, 422, 'Code must be 2–24 chars: A–Z, 0–9, underscore');
    if (!validatePlanBody(req.body, res)) return undefined;

    const clash = await SaasPlan.findOne({ where: { code } });
    if (clash) return sendError(res, 409, `Code ${code} is already used by ${clash.name}`);

    const plan = await SaasPlan.create({
      name, code,
      priceMonthlyPaise: paiseOrZero(req.body.priceMonthlyPaise),
      priceYearlyPaise: paiseOrZero(req.body.priceYearlyPaise),
      commissionPercent: req.body.commissionPercent === undefined ? 0 : Number(req.body.commissionPercent),
      trialDays: intOrNull(req.body.trialDays) || 0,
      payoutCadence: CADENCES.includes(req.body.payoutCadence) ? req.body.payoutCadence : 'weekly',
      minPayoutPaise: paiseOrZero(req.body.minPayoutPaise),
      limits: cleanLimits(req.body.limits),
      features: cleanFeatures(req.body.features),
      isActive: req.body.isActive === undefined ? true : !!req.body.isActive,
      isPublic: req.body.isPublic === undefined ? true : !!req.body.isPublic,
      isInternal: !!req.body.isInternal,
      sortOrder: intOrNull(req.body.sortOrder) || 0,
    });
    await audit(req, { action: 'saas_plan.create', entity: 'saas_plan', entityId: plan.id, after: plan.toJSON() });
    return sendSuccess(res, 201, 'Plan created', plan);
  } catch (error) {
    next(error);
  }
};

/** PUT /admin/platform/plans/:id — edit a plan (does not retroactively change assigned vendors) */
const updatePlan = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 422, 'Invalid plan');
    const plan = await SaasPlan.findByPk(req.params.id);
    if (!plan) return sendError(res, 404, 'Plan not found');
    if (!validatePlanBody(req.body, res)) return undefined;

    const before = plan.toJSON();
    const b = req.body;
    if (b.name !== undefined) { const n = String(b.name).trim(); if (!n) return sendError(res, 422, 'Plan name is required'); plan.name = n; }
    if (b.priceMonthlyPaise !== undefined) plan.priceMonthlyPaise = paiseOrZero(b.priceMonthlyPaise);
    if (b.priceYearlyPaise !== undefined) plan.priceYearlyPaise = paiseOrZero(b.priceYearlyPaise);
    if (b.commissionPercent !== undefined) plan.commissionPercent = Number(b.commissionPercent);
    if (b.trialDays !== undefined) plan.trialDays = intOrNull(b.trialDays) || 0;
    if (b.payoutCadence !== undefined) plan.payoutCadence = b.payoutCadence;
    if (b.minPayoutPaise !== undefined) plan.minPayoutPaise = paiseOrZero(b.minPayoutPaise);
    if (b.limits !== undefined) plan.limits = cleanLimits(b.limits);
    if (b.features !== undefined) plan.features = cleanFeatures(b.features);
    if (b.isActive !== undefined) plan.isActive = !!b.isActive;
    if (b.isPublic !== undefined) plan.isPublic = !!b.isPublic;
    if (b.sortOrder !== undefined) plan.sortOrder = intOrNull(b.sortOrder) || 0;
    // code and isInternal are immutable after creation.
    await plan.save();
    await audit(req, { action: 'saas_plan.update', entity: 'saas_plan', entityId: plan.id, before, after: plan.toJSON() });
    return sendSuccess(res, 200, 'Plan updated', plan);
  } catch (error) {
    next(error);
  }
};

// ===== Assign a plan to a vendor =====

/** POST /admin/platform/vendors/:id/plan — put a vendor on a plan (writes subscription + commission) */
const assignVendorPlan = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    if (!isUuid(req.params.id)) { await t.rollback(); return sendError(res, 422, 'Invalid vendor'); }
    const vendor = await Vendor.findByPk(req.params.id, { transaction: t });
    if (!vendor) { await t.rollback(); return sendError(res, 404, 'Vendor not found'); }

    if (!isUuid(req.body.planId)) { await t.rollback(); return sendError(res, 422, 'A plan is required'); }
    const plan = await SaasPlan.findByPk(req.body.planId, { transaction: t });
    if (!plan) { await t.rollback(); return sendError(res, 404, 'Plan not found'); }
    if (!plan.isActive) { await t.rollback(); return sendError(res, 409, 'That plan is not active'); }

    const billingCycle = CYCLES.includes(req.body.billingCycle) ? req.body.billingCycle : 'monthly';

    const now = new Date();
    const trialing = plan.trialDays > 0;
    const trialEndsAt = trialing ? new Date(now.getTime() + plan.trialDays * 86400000) : null;
    const currentPeriodStart = now;
    const currentPeriodEnd = trialing ? trialEndsAt : addPeriod(now, billingCycle);

    const fields = {
      planId: plan.id,
      status: trialing ? 'trialing' : 'active',
      billingCycle,
      startedAt: now,
      currentPeriodStart,
      currentPeriodEnd,
      trialEndsAt,
      cancelAtPeriodEnd: false,
      autoRenew: true,
      commissionPercentSnapshot: plan.commissionPercent,
      limitsSnapshot: plan.limits,
      payoutCadenceSnapshot: plan.payoutCadence,
    };

    const existing = await VendorSubscription.findOne({ where: { vendorId: vendor.id }, transaction: t });
    let subscription;
    if (existing) { subscription = await existing.update(fields, { transaction: t }); }
    else { subscription = await VendorSubscription.create({ vendorId: vendor.id, ...fields }, { transaction: t }); }

    // Drive settlement commission from the plan: retire the vendor's active rule, add a new one.
    await CommissionRule.update({ isActive: false }, { where: { vendorId: vendor.id, isActive: true }, transaction: t });
    await CommissionRule.create({
      vendorId: vendor.id,
      percent: plan.commissionPercent,
      effectiveFrom: now,
      isActive: true,
      createdBy: req.user.id,
      note: `plan:${plan.code}`,
    }, { transaction: t });

    await audit(req, { action: 'vendor.plan.assign', entity: 'vendor_subscription', entityId: subscription.id,
      after: { vendorId: vendor.id, planCode: plan.code, status: subscription.status, commissionPercent: plan.commissionPercent } }, t);
    await t.commit();

    const full = await VendorSubscription.findByPk(subscription.id, { include: [{ model: SaasPlan, as: 'plan' }] });
    return sendSuccess(res, 200, 'Plan assigned', full);
  } catch (error) {
    await t.rollback().catch(() => {});
    next(error);
  }
};

module.exports = { getPlans, createPlan, updatePlan, assignVendorPlan };
