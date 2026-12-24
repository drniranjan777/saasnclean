const { Op, col, cast, literal, where: sqlWhere } = require('sequelize');
const User = require('../models/user.model');
const { Location } = require('../models/location.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid } = require('../utils/location-scope');
const { STAFF_ROLES } = require('../utils/roles');
const staffService = require('../services/staff.service');

/**
 * Store staff accounts for the owner's Team page (admin-only routes): branch managers, counter staff and workshop
 * staff of every store. Owners, the Super Admin, delivery partners and customers are never listed or changed here.
 */

const fail = (res, error, next) => (error.statusCode ? sendError(res, error.statusCode, error.message) : next(error));

// Roles compared as text, so a database without the newer enum values finds nobody instead of failing
const roleText = () => cast(col('User.role'), 'text');
const LOCATION = { model: Location, as: 'location', attributes: ['id', 'name'] };

/**
 * GET /api/v1/admin/staff?locationId=&role=
 * Staff of one store (?locationId=, else the store picked in the panel's switcher) or of every store
 * (?locationId=all, or no store picked), ordered by
 * store name, then level (manager, counter, workshop), then name.
 */
const listStaff = async (req, res, next) => {
  try {
    const { role } = req.query;
    // ?locationId wins over the panel's store header (?locationId=all: every store, whatever the header); a header
    // that isn't a store id means every store (as elsewhere)
    const picked = req.headers['x-location-id'];
    const asked = req.query.locationId;
    const locationId = asked === 'all' ? null : (asked || (isUuid(picked) ? picked : null));
    if (locationId && !isUuid(locationId)) return sendError(res, 422, 'Invalid store');
    if (role && !STAFF_ROLES.includes(role)) return sendError(res, 422, 'Unknown staff role');

    const users = await User.findAll({
      where: {
        [Op.and]: [
          sqlWhere(roleText(), { [Op.in]: role ? [role] : STAFF_ROLES }),
          ...(locationId ? [{ locationId }] : []),
        ],
      },
      attributes: ['id', 'name', 'email', 'phone', 'role', 'isActive', 'lastLoginAt', 'locationId'],
      include: [LOCATION],
      order: [
        [col('location.name'), 'ASC NULLS LAST'],
        [literal(`CASE "User"."role"::text WHEN 'manager' THEN 0 WHEN 'counter_staff' THEN 1 ELSE 2 END`), 'ASC'],
        ['name', 'ASC'],
        ['id', 'ASC'],
      ],
    });
    return sendSuccess(res, 200, 'Staff fetched', users.map(u => staffService.staffView(u)));
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/admin/staff { name, email, phone, password, role, locationId }
 * A new staff login at an active store (201). Email or phone used by any other account: 409.
 */
const createStaff = async (req, res, next) => {
  try {
    const input = staffService.staffInput(req.body);
    const { user, location } = await staffService.createStaff(input);
    return sendSuccess(res, 201, 'Staff account created', staffService.staffView(user, location));
  } catch (error) {
    fail(res, error, next);
  }
};

/**
 * PUT /api/v1/admin/staff/:id { name?, email?, phone?, password?, role?, locationId?, isActive? }
 * Edit, move to another store, change level (among the three staff levels), reset the password, or (de)activate.
 * Only staff accounts: any other id is 404.
 */
const updateStaff = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 404, 'Staff member not found');
    const user = await User.findOne({ where: { [Op.and]: [{ id: req.params.id }, sqlWhere(roleText(), { [Op.in]: STAFF_ROLES })] } });
    if (!user) return sendError(res, 404, 'Staff member not found');
    const input = staffService.staffInput(req.body, { partial: true });
    const { location } = await staffService.updateStaff(user, input);
    return sendSuccess(res, 200, 'Staff account updated', staffService.staffView(user, location));
  } catch (error) {
    fail(res, error, next);
  }
};

module.exports = { listStaff, createStaff, updateStaff };
