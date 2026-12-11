const { Op } = require('sequelize');
const VendorSubscription = require('../models/vendor-subscription.model');
const SaasPlan = require('../models/saas-plan.model');
const { Location } = require('../models/location.model');
const User = require('../models/user.model');
const { PromoCode } = require('../models/promocode.model');
const { Booking } = require('../models/booking.model');

// Plan limits that gate vendor usage. A limit of null/undefined means unlimited for that key.
// Each counter returns how many of that resource the vendor already has.
const COUNTERS = {
  maxStores: (vendorId, transaction) => Location.count({ where: { vendorId }, transaction }),
  maxStaff: (vendorId, transaction) => User.count({ where: { vendorId, role: 'manager' }, transaction }),
  maxPromos: (vendorId, transaction) => PromoCode.count({ where: { vendorId }, transaction }),
  maxOrdersPerMonth: (vendorId, transaction) => Booking.count({ where: { vendorId, created_at: { [Op.gte]: startOfMonth() } }, transaction }),
};

const NOUN = { maxStores: 'stores', maxStaff: 'staff members', maxPromos: 'promotions', maxOrdersPerMonth: 'orders this month' };

function startOfMonth() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/**
 * Effective entitlements for a vendor. Source of truth is the subscription's frozen
 * `limitsSnapshot` (falls back to the live plan). No subscription, or an internal/platform
 * plan, means unlimited — so existing/untiered vendors are never blocked.
 */
const resolve = async (vendorId, { transaction } = {}) => {
  if (!vendorId) return { planCode: null, unlimited: true, limits: {}, features: {} };
  const sub = await VendorSubscription.findOne({
    where: { vendorId },
    include: [{ model: SaasPlan, as: 'plan', attributes: ['code', 'limits', 'features', 'isInternal'] }],
    transaction,
  });
  if (!sub) return { planCode: null, unlimited: true, limits: {}, features: {} };
  const plan = sub.plan;
  if (plan?.isInternal) return { planCode: plan.code, unlimited: true, limits: {}, features: plan.features || {} };
  const snap = sub.limitsSnapshot && Object.keys(sub.limitsSnapshot).length ? sub.limitsSnapshot : (plan?.limits || {});
  return { planCode: plan?.code || null, unlimited: false, limits: snap, features: plan?.features || {}, status: sub.status };
};

/**
 * Throw a 402 "plan limit reached — upgrade" error if adding one more of `key` would exceed
 * the vendor's plan. Call BEFORE creating the resource (inside the same transaction if any).
 */
const assertCanAdd = async (vendorId, key, { transaction } = {}) => {
  const { unlimited, limits } = await resolve(vendorId, { transaction });
  if (unlimited) return;
  const limit = limits[key];
  if (limit === null || limit === undefined) return; // this key is unlimited on the plan
  const current = await COUNTERS[key](vendorId, transaction);
  if (current >= limit) {
    const err = new Error(`You've reached your plan's limit of ${limit} ${NOUN[key]}. Upgrade your plan to add more.`);
    err.statusCode = 402;
    throw err;
  }
};

/** Current usage against limits, for the vendor portal and the platform vendor-detail view. */
const usage = async (vendorId, { transaction } = {}) => {
  const ent = await resolve(vendorId, { transaction });
  const [stores, staff, promos, ordersThisMonth] = await Promise.all([
    COUNTERS.maxStores(vendorId, transaction),
    COUNTERS.maxStaff(vendorId, transaction),
    COUNTERS.maxPromos(vendorId, transaction),
    COUNTERS.maxOrdersPerMonth(vendorId, transaction),
  ]);
  return {
    planCode: ent.planCode,
    unlimited: ent.unlimited,
    limits: ent.limits,
    features: ent.features,
    usage: { stores, staff, promos, ordersThisMonth },
  };
};

module.exports = { resolve, assertCanAdd, usage };
