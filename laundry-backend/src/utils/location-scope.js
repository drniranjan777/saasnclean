const { Op } = require('sequelize');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuid = (value) => typeof value === 'string' && UUID_PATTERN.test(value);

/**
 * Location scoping for staff requests.
 *
 * `req.scope` (set by scope.middleware for the vendor-scoped POS) bounds a request to one tenant's
 * stores: `req.scope.locationIds` is the list of store ids the caller may act on (a vendor owner's own
 * stores, or a single store for a manager). When it is absent the original single-store / platform-admin
 * behaviour applies, so the admin area and existing callers are unchanged.
 */
const scopedLocationId = (req) => {
  if (req.user?.role === 'manager') return req.user.locationId;
  const picked = req.headers['x-location-id'];
  if (!isUuid(picked)) return null;
  // A tenant-scoped caller may only narrow to one of their own stores
  if (Array.isArray(req.scope?.locationIds) && !req.scope.locationIds.includes(picked)) return null;
  return picked;
};

/** `where` fragment for models with a locationId column */
const locationFilter = (req) => {
  const locationId = scopedLocationId(req);
  if (locationId) return { locationId };
  // No single store picked: a tenant-scoped caller still sees only their own stores
  if (Array.isArray(req.scope?.locationIds)) return { locationId: { [Op.in]: req.scope.locationIds } };
  return {};
};

/** Whether this request may act on a row at `locationId` */
const canAccessLocation = (req, locationId) => {
  if (req.user?.role === 'manager') return locationId === req.user.locationId;
  if (Array.isArray(req.scope?.locationIds)) return req.scope.locationIds.includes(locationId);
  return true;
};

module.exports = { isUuid, scopedLocationId, locationFilter, canAccessLocation };
