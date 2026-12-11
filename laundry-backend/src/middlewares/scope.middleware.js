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

module.exports = { attachLocationScope };
