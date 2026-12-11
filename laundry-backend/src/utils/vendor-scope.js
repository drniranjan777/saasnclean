const { isUuid } = require('./location-scope');

/**
 * Vendor (tenant) scoping, the marketplace counterpart to location-scope.js.
 *
 * The vendor a staff request is limited to:
 *  - a vendor owner ('vendor') or branch manager ('manager') is locked to their own
 *    vendor and cannot widen it;
 *  - a platform admin ('admin') sees every vendor, and may narrow to one with the
 *    X-Vendor-Id header (the super-admin vendor switcher).
 *
 * null means "all vendors" (platform admin with no vendor picked) — this is what the
 * current admin panel sends today, so its behaviour is unchanged.
 */
const scopedVendorId = (req) => {
  if (req.user?.role === 'vendor' || req.user?.role === 'manager') {
    return req.user.vendorId || null;
  }
  const picked = req.headers['x-vendor-id'];
  return isUuid(picked) ? picked : null;
};

/** `where` fragment for models with a vendorId column (empty = no vendor restriction) */
const vendorFilter = (req) => {
  const vendorId = scopedVendorId(req);
  return vendorId ? { vendorId } : {};
};

/**
 * Whether this request may act on a row belonging to `vendorId`.
 * A platform admin with no vendor picked may act on any vendor; everyone else is
 * limited to their own vendor. A null row vendor is treated as the default/platform
 * tenant and is only reachable by an unscoped platform admin.
 */
const canAccessVendor = (req, vendorId) => {
  const scope = scopedVendorId(req);
  if (!scope) return true;
  return scope === vendorId;
};

module.exports = { scopedVendorId, vendorFilter, canAccessVendor };
