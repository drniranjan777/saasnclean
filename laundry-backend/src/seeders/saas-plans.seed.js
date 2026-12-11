/**
 * Seed the default SaaS tiers and pin the platform's own vendor (NCLEAN) to the internal
 * PLATFORM plan. Idempotent: upserts by plan code, so it is safe to re-run.
 *
 *   npm run seed:saas
 */
const { sequelize, connectDB } = require('../config/db');
const SaasPlan = require('../models/saas-plan.model');
const VendorSubscription = require('../models/vendor-subscription.model');
const Vendor = require('../models/vendor.model');

const R = (rupees) => Math.round(rupees * 100); // ₹ → paise

// commissionPercent is the platform's cut on the vendor's orders; a null limit = unlimited.
const PLANS = [
  { code: 'FREE', name: 'Free', priceMonthlyPaise: 0, priceYearlyPaise: 0, commissionPercent: 20, trialDays: 0,
    payoutCadence: 'monthly', minPayoutPaise: R(500),
    limits: { maxStores: 1, maxStaff: 2, maxPromos: 1, maxOrdersPerMonth: 50 },
    features: { analytics: false, prioritySupport: false, sponsoredListings: false }, sortOrder: 1 },
  { code: 'STARTER', name: 'Starter', priceMonthlyPaise: R(499), priceYearlyPaise: R(4990), commissionPercent: 15, trialDays: 14,
    payoutCadence: 'weekly', minPayoutPaise: R(250),
    limits: { maxStores: 2, maxStaff: 5, maxPromos: 5, maxOrdersPerMonth: 500 },
    features: { analytics: true, prioritySupport: false, sponsoredListings: false }, sortOrder: 2 },
  { code: 'PRO', name: 'Pro', priceMonthlyPaise: R(1499), priceYearlyPaise: R(14990), commissionPercent: 10, trialDays: 14,
    payoutCadence: 'daily', minPayoutPaise: R(100),
    limits: { maxStores: 5, maxStaff: 20, maxPromos: 20, maxOrdersPerMonth: 5000 },
    features: { analytics: true, prioritySupport: true, sponsoredListings: true }, sortOrder: 3 },
  { code: 'ENTERPRISE', name: 'Enterprise', priceMonthlyPaise: R(4999), priceYearlyPaise: R(49990), commissionPercent: 7, trialDays: 0,
    payoutCadence: 'daily', minPayoutPaise: 0,
    limits: { maxStores: null, maxStaff: null, maxPromos: null, maxOrdersPerMonth: null },
    features: { analytics: true, prioritySupport: true, sponsoredListings: true }, sortOrder: 4 },
  // Internal: the platform's own vendor. Unlimited, no extra commission, not purchasable.
  { code: 'PLATFORM', name: 'Platform (internal)', priceMonthlyPaise: 0, priceYearlyPaise: 0, commissionPercent: 0, trialDays: 0,
    payoutCadence: 'daily', minPayoutPaise: 0,
    limits: { maxStores: null, maxStaff: null, maxPromos: null, maxOrdersPerMonth: null },
    features: { analytics: true, prioritySupport: true, sponsoredListings: true },
    isInternal: true, isPublic: false, sortOrder: 99 },
];

const seed = async ({ logger = console } = {}) => {
  const byCode = {};
  for (const p of PLANS) {
    const [plan] = await SaasPlan.findOrCreate({ where: { code: p.code }, defaults: p });
    await plan.update(p); // keep an existing row in step with the definition
    byCode[p.code] = plan;
    logger.log(`plan ${p.code}`);
  }

  // Pin NCLEAN to PLATFORM so the platform's own vendor is never on a paid tier.
  const nclean = await Vendor.findOne({ where: { code: 'NCLEAN' } });
  if (nclean) {
    const platform = byCode.PLATFORM;
    const fields = {
      planId: platform.id, status: 'active', billingCycle: 'monthly', startedAt: new Date(),
      currentPeriodStart: new Date(), currentPeriodEnd: null, trialEndsAt: null,
      cancelAtPeriodEnd: false, autoRenew: true,
      commissionPercentSnapshot: platform.commissionPercent, limitsSnapshot: platform.limits,
      payoutCadenceSnapshot: platform.payoutCadence,
    };
    const existing = await VendorSubscription.findOne({ where: { vendorId: nclean.id } });
    if (existing) await existing.update(fields);
    else await VendorSubscription.create({ vendorId: nclean.id, ...fields });
    logger.log('pinned NCLEAN → PLATFORM');
  } else {
    logger.log('NCLEAN vendor not found — skipped pin');
  }

  return { plans: PLANS.length };
};

if (require.main === module) {
  connectDB()
    .then(() => seed())
    .then(() => sequelize.close())
    .then(() => process.exit(0))
    .catch((err) => { console.error('Seed failed:', err.message); process.exit(1); });
}

module.exports = { seed, PLANS };
