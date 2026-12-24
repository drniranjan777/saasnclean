const { TIME_ZONE, UTC_OFFSET } = require('../config/store-time');
const { searchDigits } = require('./phone');
const { Op, literal, where: sqlWhere, fn, col } = require('sequelize');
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
 * SQL conditions on "Booking" for an open order's date, the same one its card shows: the pickup (day and slot start)
 * for an app order not picked up yet, else the due day and time.
 * - today: that day is today; late: the day has passed, or today's time has
 */
const DUE = ['today', 'late'];
const PICKUP_DATE_SHOWN = `("Booking"."order_type" = 'online' AND "Booking"."status" IN ('pending', 'confirmed', 'pickup_scheduled'))`;
const DUE_DAY = `(CASE WHEN ${PICKUP_DATE_SHOWN} THEN "Booking"."pickup_date" ELSE "Booking"."estimated_delivery_date" END)`;
const DUE_TIME = `(CASE WHEN ${PICKUP_DATE_SHOWN} THEN (SELECT LPAD(SUBSTRING(ts.start_time FROM '^[0-9]{1,2}:[0-9]{2}'), 5, '0') FROM time_slots ts WHERE ts.id = "Booking"."time_slot_id") ELSE "Booking"."due_time" END)`;
const dueSql = (due, date = new Date()) => {
  const day = date.toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TIME_ZONE });
  const open = `"Booking"."status" NOT IN ('delivered', 'collected', 'cancelled')`;
  return due === 'today' ? `(${open} AND ${DUE_DAY} = '${day}')`
    : `(${open} AND (${DUE_DAY} < '${day}' OR (${DUE_DAY} = '${day}' AND ${DUE_TIME} < '${time}')))`;
};

/** A day range (YYYY-MM-DD, the store's time zone), both days included, as a condition on a time */
const dayRange = (from, to) => {
  const range = {};
  if (from) range[Op.gte] = new Date(`${from}T00:00:00${INDIA}`);
  if (to) {
    const end = new Date(`${to}T00:00:00${INDIA}`);
    end.setDate(end.getDate() + 1);
    range[Op.lt] = end;
  }
  return range;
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
 * - due: today | late, open orders whose pickup or due date is today or has passed (see DUE above); left out with
 *   { stage: false } too.
 * - finishedFrom / finishedTo: the day the order was delivered or collected (YYYY-MM-DD), inclusive
 * Returns { where } or { error } for a bad filter.
 */
const staffOrderFilters = (req, { stage: withStage = true } = {}) => {
  const { search, dateFrom, dateTo, driverId, orderType, paymentStatus, paymentMethod, bookingType, timeSlotId, locationId, pickupFrom, pickupTo, finishedFrom, finishedTo } = req.query;
  const stage = withStage ? req.query.stage : undefined;
  const due = withStage ? req.query.due : undefined;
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
    where.created_at = dayRange(dateFrom, dateTo);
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

  if (due !== undefined && due !== '') {
    if (!DUE.includes(due)) return { error: 'due must be today or late' };
    where[Op.and] = [...(where[Op.and] || []), literal(dueSql(due))];
  }

  if (finishedFrom || finishedTo) {
    if ((finishedFrom && !DAY.test(finishedFrom)) || (finishedTo && !DAY.test(finishedTo))) return { error: 'Dates must be YYYY-MM-DD' };
    const at = fn('COALESCE', col('Booking.delivered_at'), col('Booking.collected_at'));
    where[Op.and] = [...(where[Op.and] || []), sqlWhere(at, dayRange(finishedFrom, finishedTo))];
  }

  return { where };
};

/** Start of today in India time, as a Date (dashboard "today" figures match the date filter above) */
const startOfIndiaDay = (date = new Date()) => {
  const day = date.toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
  return new Date(`${day}T00:00:00${INDIA}`);
};

module.exports = { staffOrderFilters, startOfIndiaDay, searchTerm, likeText, stageOf, dueSql, STAGES };
