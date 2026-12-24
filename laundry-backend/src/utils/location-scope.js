const { isBranchRole } = require('./roles');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuid = (value) => typeof value === 'string' && UUID_PATTERN.test(value);

/**
 * The location a staff request is limited to: a branch user's own location (manager, counter or workshop staff;
 * the header is ignored), or the location the owner picked in the admin panel's switcher (X-Location-Id header).
 * null means all locations, which only the owner can get: a branch user without a location is refused by
 * authenticate, and even then gets an impossible location here rather than null.
 */
const NO_LOCATION = '00000000-0000-0000-0000-000000000000';
const scopedLocationId = (req) => {
  if (isBranchRole(req.user?.role)) return req.user.locationId || NO_LOCATION;
  const picked = req.headers['x-location-id'];
  return isUuid(picked) ? picked : null;
};

/** `where` fragment for models with a locationId column */
const locationFilter = (req) => {
  const locationId = scopedLocationId(req);
  return locationId ? { locationId } : {};
};

/**
 * The owner can act on any location; branch users (manager, counter or workshop staff) only on their own.
 * Customers pass through here too (their own orders are found by userId), so this lists the store-bound roles
 * instead of allowing only 'admin'. A branch user without a location matches nothing.
 */
const canAccessLocation = (req, locationId) => !isBranchRole(req.user?.role)
  || (Boolean(req.user.locationId) && locationId === req.user.locationId);

module.exports = { isUuid, scopedLocationId, locationFilter, canAccessLocation };
