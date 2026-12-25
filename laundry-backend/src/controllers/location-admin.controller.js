const { Op, col, cast, where: sqlWhere } = require('sequelize');
const { sequelize } = require('../config/db');
const User = require('../models/user.model');
const { Booking, TimeSlot } = require('../models/booking.model');
const { Category, Item } = require('../models/category.model');
const ServiceablePincode = require('../models/serviceable-pincode.model');
const { Location, LocationItemPrice, LocationTimeSlot } = require('../models/location.model');
const PosDraft = require('../models/pos-draft.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid } = require('../utils/location-scope');
const { audit } = require('../services/audit.service');
const { STAFF_ROLES, isBranchRole } = require('../utils/roles');
const staffService = require('../services/staff.service');
const { cleanTaxId, taxIdProblem } = require('../utils/tax');
const { PLACE } = require('../utils/place');
const account = require('../services/store-account.service');

const CODE_PATTERN = /^[A-Z0-9]{2,10}$/;
const MANAGER_FIELDS = ['id', 'name', 'email', 'phone', 'isActive', 'lastLoginAt'];

const cleanCode = (value) => String(value || '').trim().toUpperCase();
const blankToNull = (value) => (value === undefined ? undefined : (String(value).trim() || null));

/** Location fields an admin can set (undefined = leave unchanged) */
const locationInput = (body) => ({
  name: body.name !== undefined ? String(body.name).trim() : undefined,
  addressLine: blankToNull(body.addressLine),
  city: blankToNull(body.city),
  state: blankToNull(body.state),
  pincode: blankToNull(body.pincode),
  phone: blankToNull(body.phone),
  email: blankToNull(body.email),
  gstin: body.gstin !== undefined ? (cleanTaxId(String(body.gstin).trim().toUpperCase()) || null) : undefined,
  isActive: body.isActive,
  sortOrder: body.sortOrder !== undefined ? parseInt(body.sortOrder) || 0 : undefined,
});

const withoutUndefined = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

/** 409 message when the code or invoice prefix is taken by another location */
const findClash = async ({ code, invoicePrefix }, exceptId) => {
  const where = { [Op.or]: [] };
  if (code) where[Op.or].push({ code });
  if (invoicePrefix) where[Op.or].push({ invoicePrefix });
  if (where[Op.or].length === 0) return null;
  if (exceptId) where.id = { [Op.ne]: exceptId };
  const other = await Location.findOne({ where });
  if (!other) return null;
  return other.code === code ? `Code ${code} is already used by ${other.name}` : `Invoice prefix ${invoicePrefix} is already used by ${other.name}`;
};

/**
 * A location with its counts and its branch managers (contacts). counts.staff counts every staff level of the store
 * (managers, counter and workshop staff); the managers list stays managers only (the Locations page edits them).
 */
const summarise = async (location) => {
  const [pincodes, drivers, orders, staff, managers] = await Promise.all([
    ServiceablePincode.count({ where: { locationId: location.id } }),
    User.count({ where: { locationId: location.id, role: 'driver' } }),
    Booking.count({ where: { locationId: location.id } }),
    // role as text: a database without the newer staff enum values (migration 037) counts managers only
    User.count({ where: { [Op.and]: [{ locationId: location.id }, sqlWhere(cast(col('role'), 'text'), { [Op.in]: STAFF_ROLES })] } }),
    User.findAll({ where: { locationId: location.id, role: 'manager' }, attributes: MANAGER_FIELDS, order: [['name', 'ASC']] }),
  ]);
  return { ...location.toJSON(), counts: { pincodes, drivers, orders, staff }, managers };
};

// ========== LOCATIONS ==========

/**
 * GET /api/v1/admin/locations
 * Owner: all locations. A branch user (manager, counter or workshop staff): their own location only; counter and
 * workshop staff don't get the managers' contact details.
 */
const getLocations = async (req, res, next) => {
  try {
    const branch = isBranchRole(req.user.role);
    const where = branch ? { id: req.user.locationId } : {};
    const locations = await Location.findAll({ where, order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
    const rows = await Promise.all(locations.map(summarise));
    const withContacts = !branch || req.user.role === 'manager';
    return sendSuccess(res, 200, 'Locations fetched', withContacts ? rows : rows.map(({ managers, ...row }) => row));
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/admin/locations
 */
const createLocation = async (req, res, next) => {
  try {
    const input = withoutUndefined(locationInput(req.body));
    const code = cleanCode(req.body.code);
    const invoicePrefix = cleanCode(req.body.invoicePrefix) || code;
    if (!input.name) return sendError(res, 422, 'Location name is required');
    if (taxIdProblem(input.gstin)) return sendError(res, 422, taxIdProblem(input.gstin));
    if (!CODE_PATTERN.test(code)) return sendError(res, 422, 'Code must be 2-10 letters or digits, e.g. KRM');
    if (!CODE_PATTERN.test(invoicePrefix)) return sendError(res, 422, 'Invoice prefix must be 2-10 letters or digits');

    const clash = await findClash({ code, invoicePrefix });
    if (clash) return sendError(res, 409, clash);

    const location = await sequelize.transaction(async (t) => {
      if (input.isActive !== false) await account.assertRoom(t);
      return Location.create({ ...input, code, invoicePrefix, invoiceCounter: 0 }, { transaction: t });
    });
    return sendSuccess(res, 201, 'Location created', await summarise(location));
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/admin/locations/:id
 */
const updateLocation = async (req, res, next) => {
  try {
    const location = await Location.findByPk(req.params.id);
    if (!location) return sendError(res, 404, 'Location not found');

    const input = withoutUndefined(locationInput(req.body));
    if (input.name === '') return sendError(res, 422, 'Location name is required');
    if (taxIdProblem(input.gstin)) return sendError(res, 422, taxIdProblem(input.gstin));
    if (req.body.code !== undefined) {
      input.code = cleanCode(req.body.code);
      if (!CODE_PATTERN.test(input.code)) return sendError(res, 422, 'Code must be 2-10 letters or digits, e.g. KRM');
    }
    if (req.body.invoicePrefix !== undefined) {
      input.invoicePrefix = cleanCode(req.body.invoicePrefix);
      if (!CODE_PATTERN.test(input.invoicePrefix)) return sendError(res, 422, 'Invoice prefix must be 2-10 letters or digits');
    }

    const clash = await findClash({ code: input.code, invoicePrefix: input.invoicePrefix }, location.id);
    if (clash) return sendError(res, 409, clash);

    await sequelize.transaction(async (t) => {
      // Opening it again takes a place, like a new one. Read again here: it may have been closed or opened meanwhile.
      if (input.isActive === true) {
        await location.reload({ transaction: t, lock: t.LOCK.UPDATE });
        if (!location.isActive) await account.assertRoom(t);
      }
      await location.update(input, { transaction: t });
    });
    return sendSuccess(res, 200, 'Location updated', await summarise(location));
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/admin/locations/:id
 * Only for a location nothing points at yet; otherwise deactivate it.
 */
const deleteLocation = async (req, res, next) => {
  try {
    const location = await Location.findByPk(req.params.id);
    if (!location) return sendError(res, 404, 'Location not found');

    // Staff of any level (their location_id would be cleared and they could no longer sign in) block it too
    const { counts } = await summarise(location);
    if (counts.orders || counts.pincodes || counts.drivers || counts.staff) {
      return sendError(res, 409, `This location has orders, ${PLACE.many} or staff. Deactivate it instead.`);
    }
    // Deleting the store would take them along, and their tags may be on clothes already
    const waiting = await PosDraft.count({ where: { locationId: location.id, status: ['open', 'held'], garmentCount: { [Op.gt]: 0 } } });
    if (waiting) return sendError(res, 409, `This location has ${waiting} bill${waiting === 1 ? '' : 's'} on hold at the counter. Save or delete ${waiting === 1 ? 'it' : 'them'} first.`);
    await location.destroy();
    return sendSuccess(res, 200, 'Location deleted');
  } catch (error) {
    next(error);
  }
};

// ========== BRANCH MANAGERS ==========
// The Locations page's manager endpoints. They save through the same checks as the Team page (/admin/staff:
// services/staff.service.js); the store may still be inactive here (a store being set up gets its manager first).

const managerView = (user) => Object.fromEntries(MANAGER_FIELDS.map(f => [f, user[f]]));

/**
 * POST /api/v1/admin/locations/:id/managers
 * Create a branch manager login for a location
 */
const createManager = async (req, res, next) => {
  try {
    const location = isUuid(req.params.id) ? await Location.findByPk(req.params.id) : null;
    if (!location) return sendError(res, 404, 'Location not found');

    const input = staffService.staffInput({ ...req.body, role: 'manager', locationId: location.id });
    const { user } = await staffService.createStaff(input, { requireActiveStore: false });
    return sendSuccess(res, 201, 'Manager created', managerView(user));
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    next(error);
  }
};

/**
 * PUT /api/v1/admin/managers/:id
 * Edit, move, reset password, or (de)activate a branch manager
 */
const updateManager = async (req, res, next) => {
  try {
    const manager = isUuid(req.params.id) ? await User.findOne({ where: { id: req.params.id, role: 'manager' } }) : null;
    if (!manager) return sendError(res, 404, 'Manager not found');

    const { locationId } = req.body;
    if (locationId !== undefined && (!isUuid(locationId) || !(await Location.findByPk(locationId)))) return sendError(res, 404, 'Location not found');
    // The level stays manager here (the Team page changes levels)
    const { role, ...body } = req.body; // eslint-disable-line no-unused-vars
    const input = staffService.staffInput(body, { partial: true });
    await staffService.updateStaff(manager, input, { requireActiveStore: false });

    return sendSuccess(res, 200, 'Manager updated', managerView(manager));
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    next(error);
  }
};

// ========== PRICES PER LOCATION ==========

/**
 * GET /api/v1/admin/locations/:id/prices
 * Every catalogue item with its base price and this location's override
 */
const getLocationPrices = async (req, res, next) => {
  try {
    const location = await Location.findByPk(req.params.id);
    if (!location) return sendError(res, 404, 'Location not found');

    const [items, overrides] = await Promise.all([
      Item.findAll({
        attributes: ['id', 'name', 'price', 'isActive', 'categoryId'],
        include: [{ model: Category, as: 'category', attributes: ['id', 'name'] }],
        order: [['name', 'ASC']],
      }),
      LocationItemPrice.findAll({ where: { locationId: location.id } }),
    ]);
    const byItem = new Map(overrides.map(o => [o.itemId, o]));

    return sendSuccess(res, 200, 'Location prices fetched', {
      location: { id: location.id, name: location.name, code: location.code },
      items: items.map((item) => {
        const override = byItem.get(item.id);
        return {
          itemId: item.id,
          name: item.name,
          category: item.category?.name || null,
          isActive: item.isActive,
          basePrice: parseFloat(item.price),
          price: override?.price !== null && override?.price !== undefined ? parseFloat(override.price) : null,
          isAvailable: override ? override.isAvailable : true,
        };
      }),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/admin/locations/:id/prices
 * Body: { prices: [{ itemId, price: number|null, isAvailable: boolean }] }
 * price null = use the base price. A row with neither override is removed.
 */
const updateLocationPrices = async (req, res, next) => {
  const { prices } = req.body;
  if (!Array.isArray(prices)) return sendError(res, 422, 'prices must be a list');
  for (const p of prices) {
    if (!isUuid(p.itemId)) return sendError(res, 422, 'Each price needs a valid itemId');
    if (p.price !== null && p.price !== undefined && p.price !== '' && !(parseFloat(p.price) >= 0)) {
      return sendError(res, 422, 'Prices must be 0 or more');
    }
  }

  const t = await sequelize.transaction();
  try {
    const location = await Location.findByPk(req.params.id, { transaction: t });
    if (!location) { await t.rollback(); return sendError(res, 404, 'Location not found'); }

    for (const p of prices) {
      const price = p.price === null || p.price === undefined || p.price === '' ? null : Math.round(parseFloat(p.price) * 100) / 100;
      const isAvailable = p.isAvailable !== false;
      if (price === null && isAvailable) {
        await LocationItemPrice.destroy({ where: { locationId: location.id, itemId: p.itemId }, transaction: t });
      } else {
        const [row, created] = await LocationItemPrice.findOrCreate({
          where: { locationId: location.id, itemId: p.itemId },
          defaults: { locationId: location.id, itemId: p.itemId, price, isAvailable },
          transaction: t,
        });
        if (!created) await row.update({ price, isAvailable }, { transaction: t });
      }
    }

    await t.commit();
    return sendSuccess(res, 200, 'Prices saved', { updated: prices.length });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

// ========== PICKUP SLOT CAPACITY PER LOCATION ==========

/**
 * GET /api/v1/admin/locations/:id/time-slots
 * Every time slot with its default capacity and this location's own capacity (null = default)
 */
const getLocationTimeSlots = async (req, res, next) => {
  try {
    const location = await Location.findByPk(req.params.id);
    if (!location) return sendError(res, 404, 'Location not found');

    const [slots, own] = await Promise.all([
      TimeSlot.findAll({ order: [['sortOrder', 'ASC']] }),
      LocationTimeSlot.findAll({ where: { locationId: location.id } }),
    ]);
    const bySlot = new Map(own.map(o => [o.timeSlotId, o.maxBookings]));

    return sendSuccess(res, 200, 'Location time slots fetched', {
      location: { id: location.id, name: location.name, code: location.code },
      slots: slots.map(slot => ({
        timeSlotId: slot.id,
        label: slot.label,
        isActive: slot.isActive,
        baseMaxBookings: slot.maxBookings,
        maxBookings: bySlot.has(slot.id) ? bySlot.get(slot.id) : null,
      })),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/admin/locations/:id/time-slots
 * Body: { slots: [{ timeSlotId, maxBookings: number|null }] }
 * maxBookings is orders per day at this location (0 closes the slot here); null = the slot's default.
 */
const updateLocationTimeSlots = async (req, res, next) => {
  const { slots } = req.body;
  if (!Array.isArray(slots)) return sendError(res, 422, 'slots must be a list');
  const isDefault = (v) => v === null || v === undefined || v === '';
  const isCapacity = (v) => ['number', 'string'].includes(typeof v) && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 10000;
  for (const s of slots) {
    if (!isUuid(s.timeSlotId)) return sendError(res, 422, 'Each slot needs a valid timeSlotId');
    if (!isDefault(s.maxBookings) && !isCapacity(s.maxBookings)) {
      return sendError(res, 422, 'Capacity must be a whole number from 0 to 10000');
    }
  }

  const t = await sequelize.transaction();
  try {
    const location = await Location.findByPk(req.params.id, { transaction: t });
    if (!location) { await t.rollback(); return sendError(res, 404, 'Location not found'); }
    const slotIds = [...new Set(slots.map(s => s.timeSlotId))];
    if (await TimeSlot.count({ where: { id: slotIds }, transaction: t }) !== slotIds.length) {
      await t.rollback();
      return sendError(res, 404, 'Time slot not found');
    }

    for (const s of slots) {
      const where = { locationId: location.id, timeSlotId: s.timeSlotId };
      if (isDefault(s.maxBookings)) {
        await LocationTimeSlot.destroy({ where, transaction: t });
      } else {
        const maxBookings = Number(s.maxBookings);
        const [row, created] = await LocationTimeSlot.findOrCreate({ where, defaults: { ...where, maxBookings }, transaction: t });
        if (!created) await row.update({ maxBookings }, { transaction: t });
      }
    }

    await audit(req, { action: 'location.slot_capacity', entity: 'location', entityId: location.id, after: { slots } }, t);
    await t.commit();
    return sendSuccess(res, 200, 'Slot capacity saved', { updated: slots.length });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

// ========== ORDERS ==========

/**
 * PATCH /api/v1/admin/bookings/:id/location
 * Move an online order to another location (store bills stay with the store that billed them)
 */
const moveBooking = async (req, res, next) => {
  const { locationId } = req.body;
  if (!isUuid(locationId)) return sendError(res, 422, 'Choose a location');

  const t = await sequelize.transaction();
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking) { await t.rollback(); return sendError(res, 404, 'Booking not found'); }
    if (booking.orderType === 'offline') {
      await t.rollback();
      return sendError(res, 400, 'Store orders stay with the location that billed them');
    }
    const location = await Location.findOne({ where: { id: locationId, isActive: true }, transaction: t });
    if (!location) { await t.rollback(); return sendError(res, 404, 'Location not found or inactive'); }

    booking.locationId = location.id;
    // A delivery boy from the old location can't keep the order
    if (booking.driverId) {
      const driver = await User.findByPk(booking.driverId, { transaction: t });
      if (driver?.locationId && driver.locationId !== location.id) booking.driverId = null;
    }
    await booking.save({ transaction: t });
    await t.commit();

    return sendSuccess(res, 200, `Order moved to ${location.name}`, {
      id: booking.id,
      locationId: booking.locationId,
      driverId: booking.driverId,
      location: { id: location.id, name: location.name, code: location.code },
    });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

module.exports = {
  getLocations, createLocation, updateLocation, deleteLocation,
  createManager, updateManager,
  getLocationPrices, updateLocationPrices,
  getLocationTimeSlots, updateLocationTimeSlots,
  moveBooking,
};
