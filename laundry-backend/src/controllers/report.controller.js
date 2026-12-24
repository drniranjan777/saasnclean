const { Location } = require('../models/location.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid, scopedLocationId } = require('../utils/location-scope');
const { isBranchRole } = require('../utils/roles');
const reports = require('../services/reports');

/**
 * Reports for the store panel (owner and branch manager) and the Super Admin. The report SQL is shared
 * (services/reports); these handlers only decide which store a request covers.
 *   Owner          all stores, or the store picked in the panel's switcher (X-Location-Id)
 *   Branch manager their own store, whatever the request says
 *   Super Admin    all stores, or ?locationId=<store id>; also the platform reports
 * Bad input answers 422 (never 403: the Super Admin client signs out on 403).
 */

// Known refusals keep their message; anything else is logged here and answered without internal details
// (a database error message would otherwise reach the browser)
const fail = (res, error) => {
  if (error.statusCode) return sendError(res, error.statusCode, error.message);
  console.error('[reports]', error);
  return sendError(res, 500, 'Could not build this report. Please try again.');
};

const storeName = async (locationId) => {
  if (!locationId) return null;
  const store = await Location.findByPk(locationId, { attributes: ['name'] });
  return store ? store.name : null;
};

/** GET /api/v1/admin/reports: the reports this panel can open */
const storeCatalogue = (req, res) => sendSuccess(res, 200, 'Reports', reports.catalogue({ platform: false }));

/** GET /api/v1/admin/reports/:report?from=&to=&group=&type= */
const storeReport = async (req, res, next) => {
  try {
    const locationId = scopedLocationId(req);
    const data = await reports.runReport(req.params.report, {
      query: req.query,
      locationId,
      storeName: await storeName(locationId),
      platform: false,
      branchView: isBranchRole(req.user.role),
    });
    return sendSuccess(res, 200, 'Report', data);
  } catch (error) {
    return fail(res, error, next);
  }
};

/** The store a Super Admin request covers: ?locationId= (checked), else all stores */
const superStore = async (req) => {
  const raw = req.query.locationId;
  if (raw === undefined || raw === '' || raw === 'all') return { locationId: null, name: null };
  if (!isUuid(String(raw))) throw Object.assign(new Error('Pick a valid store'), { statusCode: 422 });
  const store = await Location.findByPk(String(raw), { attributes: ['id', 'name'] });
  if (!store) throw Object.assign(new Error('Store not found'), { statusCode: 422 });
  return { locationId: store.id, name: store.name };
};

/** GET /api/v1/superadmin/reports: every report, platform ones included */
const superCatalogue = (req, res) => sendSuccess(res, 200, 'Reports', reports.catalogue({ platform: true }));

/** GET /api/v1/superadmin/reports/:report?from=&to=&group=&type=&locationId= */
const superReport = async (req, res, next) => {
  try {
    const { locationId, name } = await superStore(req);
    const data = await reports.runReport(req.params.report, {
      query: req.query,
      locationId,
      storeName: name,
      platform: true,
    });
    return sendSuccess(res, 200, 'Report', data);
  } catch (error) {
    return fail(res, error, next);
  }
};

/** GET /api/v1/superadmin/locations: every store, for the Super Admin's store filter */
const superLocations = async (req, res, next) => {
  try {
    const stores = await Location.findAll({
      attributes: ['id', 'name', 'code', 'isActive'],
      order: [['sortOrder', 'ASC'], ['name', 'ASC']],
    });
    return sendSuccess(res, 200, 'Stores', { locations: stores });
  } catch (error) {
    return next(error);
  }
};

module.exports = { storeCatalogue, storeReport, superCatalogue, superReport, superLocations };
