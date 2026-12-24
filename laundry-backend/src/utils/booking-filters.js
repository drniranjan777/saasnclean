const { TIME_ZONE, UTC_OFFSET } = require('../config/store-time');
const { searchDigits } = require('./phone');
const { Op } = require('sequelize');
const { isUuid, locationFilter } = require('./location-scope');
const { isBranchRole } = require('./roles');

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The staff search text: trimmed, without a leading # (order numbers are shown as #0017) */
const searchTerm = (search) => (typeof search === 'string' ? search.trim().replace(/^#\s*/, '').slice(0, 100) : '');

/** Text for LIKE / ILIKE with %, _ and \ matching themselves */
const likeText = (text) => text.replace(/[\\%_]/g, (c) => `\\${c}`);
const INDIA = UTC_OFFSET;

/**
 * Orders page stages (?stage=), defined on status and order type:
 * - new: app orders the store hasn't scheduled a pickup for yet. Cash / wallet / paid app orders and Schedule
 *   Pickup bookings are created confirmed; card / UPI checkouts not paid yet stay pending (followed up too).
 * - accepted: a pickup scheduled or done, or a store (POS) order taken in at the counter (created confirmed).
 */
const STAGES = ['new', 'accepted'];
const stageCondition = (stage) => (stage === 'new'
  ? { [Op.or]: [{ status: 'pending' }, { status: 'confirmed', orderType: 'online' }] }
  : { [Op.or]: [{ status: ['pickup_scheduled', 'picked_up'] }, { status: 'confirmed', orderType: 'offline' }] });

/** The stage of an order with this status and order type (null for every later step) */
const stageOf = (status, orderType) => {
  if (status === 'pending' || (status === 'confirmed' && orderType === 'online')) return 'new';
  if (['pickup_scheduled', 'picked_up'].includes(status) || (status === 'confirmed' && orderType === 'offline')) return 'accepted';
  return null;
};

/**
 * `where` for the staff order lists and the Order Management tab counts, so both agree:
 * - store scope (a branch user's own store, or the owner's store switcher)
 * - search: order number (with or without #), invoice number, customer name or mobile
 * - dateFrom / dateTo: order date (YYYY-MM-DD, India time), inclusive
 * - driverId: delivery partner (or 'none' for orders without one)
 * - orderType: online | offline
 * - paymentStatus: paid | pending | failed | refunded
 * - paymentMethod: cod (cash) | upi | card | wallet
 * - bookingType: standard | bulk_pickup (Schedule Pickup)
 * - timeSlotId: pickup time slot
 * - locationId: a store (the owner; a branch user — manager, counter or workshop staff — always sees their own store)
 * - pickupFrom / pickupTo: scheduled pickup date (YYYY-MM-DD), inclusive
 * - stage: new | accepted (see STAGES above), ANDed with every other filter (and with getBookings' ?status=).
 *   Left out with { stage: false } (the tab counts must not depend on the open tab).
 * Returns { where } or { error } for a bad filter.
 */
const staffOrderFilters = (req, { stage: withStage = true } = {}) => {
  const { search, dateFrom, dateTo, driverId, orderType, paymentStatus, paymentMethod, bookingType, timeSlotId, locationId, pickupFrom, pickupTo } = req.query;
  const stage = withStage ? req.query.stage : undefined;
  const where = { ...locationFilter(req) };
  if (locationId && !isBranchRole(req.user?.role)) { // a branch user always sees their own store
    if (!isUuid(locationId)) return { error: 'Invalid store' };
    where.locationId = locationId;
  }

  const s = searchTerm(search);
  if (s) {
    const like = `%${likeText(s)}%`; // % and _ match themselves
    const digits = s.replace(/\D/g, '');
    where[Op.or] = [
      { orderNumber: { [Op.iLike]: like } },
      { invoiceNumber: { [Op.iLike]: like } },
      { customerName: { [Op.iLike]: like } },
      // Mobiles are stored as 10 digits: a pasted +91 / 0 prefix is dropped
      ...(digits.length >= 3 ? [{ customerPhone: { [Op.like]: `%${searchDigits(s)}%` } }] : []),
    ];
  }

  if (dateFrom || dateTo) {
    if ((dateFrom && !DAY.test(dateFrom)) || (dateTo && !DAY.test(dateTo))) return { error: 'Dates must be YYYY-MM-DD' };
    const range = {};
    if (dateFrom) range[Op.gte] = new Date(`${dateFrom}T00:00:00${INDIA}`);
    if (dateTo) {
      const end = new Date(`${dateTo}T00:00:00${INDIA}`);
      end.setDate(end.getDate() + 1);
      range[Op.lt] = end;
    }
    where.created_at = range;
  }

  if (driverId) {
    if (driverId === 'none') where.driverId = null;
    else if (isUuid(driverId)) where.driverId = driverId;
    else return { error: 'Invalid delivery partner' };
  }

  if (orderType) {
    if (!['online', 'offline'].includes(orderType)) return { error: 'orderType must be online or offline' };
    where.orderType = orderType;
  }

  if (paymentStatus) {
    if (!['paid', 'pending', 'failed', 'refunded'].includes(paymentStatus)) return { error: 'Unknown payment status' };
    where.paymentStatus = paymentStatus;
  }

  if (paymentMethod) {
    if (!['cod', 'upi', 'card', 'wallet'].includes(paymentMethod)) return { error: 'Unknown payment method' };
    where.paymentMethod = paymentMethod;
  }

  if (bookingType) {
    if (!['standard', 'bulk_pickup'].includes(bookingType)) return { error: 'bookingType must be standard or bulk_pickup' };
    where.bookingType = bookingType;
  }

  if (timeSlotId) {
    if (!isUuid(timeSlotId)) return { error: 'Invalid time slot' };
    where.timeSlotId = timeSlotId;
  }

  if (pickupFrom || pickupTo) {
    if ((pickupFrom && !DAY.test(pickupFrom)) || (pickupTo && !DAY.test(pickupTo))) return { error: 'Pickup dates must be YYYY-MM-DD' };
    where.pickupDate = { ...(pickupFrom ? { [Op.gte]: pickupFrom } : {}), ...(pickupTo ? { [Op.lte]: pickupTo } : {}) };
  }

  if (stage !== undefined && stage !== '') {
    if (!STAGES.includes(stage)) return { error: 'Unknown stage' };
    // Through Op.and: the search above already uses Op.or, and a status (?status=) is ANDed on top
    where[Op.and] = [...(where[Op.and] || []), stageCondition(stage)];
  }

  return { where };
};

/** Start of today in India time, as a Date (dashboard "today" figures match the date filter above) */
const startOfIndiaDay = (date = new Date()) => {
  const day = date.toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
  return new Date(`${day}T00:00:00${INDIA}`);
};

module.exports = { staffOrderFilters, startOfIndiaDay, searchTerm, likeText, stageOf, STAGES };
