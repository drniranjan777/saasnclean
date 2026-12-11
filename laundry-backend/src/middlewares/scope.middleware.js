const { Location } = require('../models/location.model');
const { scopedVendorId } = require('../utils/vendor-scope');

/**
 * Bound a request to the caller's own stores for the vendor-scoped POS.
 *
 * Sets req.scope.locationIds to the store ids the caller may bill/read under:
 *  - vendor owner ('vendor'): every active store of their vendor;
 *  - branch manager ('manager'): only their own store;
 *  - platform admin with no vendor picked: left unbounded (locationIds = null), so the admin POS keeps
 *    seeing every store. (This middleware is only mounted on the vendor POS routes today.)
 *
 * The location-scope helpers (locationFilter, canAccessLocation, scopedLocationId) read req.scope, so once
 * it is set a chosen store is honoured only when it is one of these ids.
 */
const attachLocationScope = async (req, res, next) => {
  try {
    const vendorId = scopedVendorId(req);
    if (!vendorId) { req.scope = { vendorId: null, locationIds: null }; return next(); }
    const stores = await Location.findAll({ where: { vendorId, isActive: true }, attributes: ['id'] });
    let ids = stores.map((s) => s.id);
    if (req.user?.role === 'manager') ids = ids.filter((id) => id === req.user.locationId);
    req.scope = { vendorId, locationIds: ids };
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Guardrail for the merchant (vendor) panel. A vendor owner or branch manager must be
 * linked to a vendor; their requests are pinned to that vendor and cannot be widened.
 * Platform callers (admin / super_admin) stay unscoped, or narrow to one vendor with the
 * X-Vendor-Id header. Sets req.scope.vendorId for the handlers that read it.
 *
 * Mount this on every /vendor feature router so a new merchant-panel endpoint is scoped by
 * default — a handler that forgets to filter still cannot be reached without a vendorId.
 */
const requireVendorScope = (req, res, next) => {
  const role = req.user?.role;
  const vendorId = scopedVendorId(req);
  if ((role === 'vendor' || role === 'manager') && !vendorId) {
    const err = new Error('Your account is not linked to a merchant.');
    err.statusCode = 403;
    return next(err);
  }
  req.scope = { ...(req.scope || {}), vendorId };
  next();
};

module.exports = { attachLocationScope, requireVendorScope };
