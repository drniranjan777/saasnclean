const Vendor = require('../models/vendor.model');
const { sendSuccess } = require('../utils/response');

// Super-admin (platform owner) only. Guarded by authorize('super_admin') on the router.
// Vendor owners, branch managers and plain platform admins never reach these routes.
// Richer platform management (vendors, SaaS plans, finance, offers, reports) is added
// in later phases; this is the SA-0 shell endpoint that confirms access and wiring.

/** GET /api/v1/admin/platform/overview — minimal summary for the Platform console shell */
const getOverview = async (req, res, next) => {
  try {
    const [total, active, pending, suspended] = await Promise.all([
      Vendor.count(),
      Vendor.count({ where: { status: 'active' } }),
      Vendor.count({ where: { status: 'pending' } }),
      Vendor.count({ where: { status: 'suspended' } }),
    ]);
    return sendSuccess(res, 200, 'Platform overview', {
      ok: true,
      vendors: { total, active, pending, suspended },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { getOverview };
