const { TIME_ZONE } = require('../config/store-time');
const { fn, col, literal, Op } = require('sequelize');
const { Booking, TimeSlot } = require('../models/booking.model');
const { LocationTimeSlot } = require('../models/location.model');
const BookingEvent = require('../models/booking-event.model');
const User = require('../models/user.model');
const { sequelize } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid, canAccessLocation, locationFilter } = require('../utils/location-scope');
const { staffOrderFilters, startOfIndiaDay, stageOf, dueSql } = require('../utils/booking-filters');
const { cashDue } = require('../utils/helpers');
const { ORDER_STATUS, ORDER_STATUS_CORRECTIONS } = require('../utils/constants');
const { recordPayment } = require('../services/payment-ledger.service');
const { dayIn, isDay } = require('../services/pickup-availability.service');
const { recordStaffEvent } = require('./booking-event.controller');
const { loadStaffCard } = require('../services/order-card.service');
const { startPickup } = require('../services/pickup-start.service');
const { PROCESS_STEPS, setProcessStep, undoProcessStep } = require('../services/process-step.service');

const STATUSES = Object.values(ORDER_STATUS);
const label = (status) => (status || '').replace(/_/g, ' ');
const when = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE });

const cleanName = (value) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '');
const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

/** A handover time from the form: now when empty; never in the future or before the order was placed. */
const handoverTime = (value, booking) => {
  if (value === undefined || value === null || value === '') return { at: new Date() };
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return { error: 'Enter a valid date and time' };
  if (at.getTime() > Date.now() + 5 * 60 * 1000) return { error: 'The time can\'t be in the future' };
  const placed = booking.get('created_at');
  if (placed && at < new Date(placed)) return { error: 'The time can\'t be before the order was placed' };
  return { at };
};

/**
 * Checks for an optional cash payment taken at the handover. Payment is recorded only when staff enter it,
 * so confirming the handover never changes the payment status on its own.
 */
const cashCheck = (booking, cashCollected) => {
  if (cashCollected === undefined || cashCollected === null || cashCollected === '') return { due: 0, amount: null };
  if (!(typeof cashCollected === 'number' && Number.isFinite(cashCollected) && cashCollected >= 0)) return { error: 'Cash received must be an amount in rupees' };
  const due = cashDue(booking);
  if (due === 0) return { error: 'Nothing is due in cash on this order' };
  if (Math.round(cashCollected * 100) < Math.round(due * 100)) return { error: `₹${due} is due on this order; ₹${cashCollected} is not enough` };
  return { due, amount: cashCollected };
};

/** Shared request checks for the two handover confirmations */
const handoverInput = (body, nameField) => {
  const name = cleanName(body[nameField]);
  const note = cleanText(body.note);
  if (name.length < 2 || name.length > 100) return { error: nameField === 'receiverName' ? 'Enter who received the order' : 'Enter who collected the order' };
  if (note.length > 500) return { error: 'Notes can be at most 500 characters' };
  return { name, note: note || null };
};

/**
 * POST /api/v1/admin/bookings/:id/deliver
 * Confirm an order out for delivery as delivered. Body: { receiverName, deliveredAt?, partnerId?, note?, cashCollected? }
 * - Records when, who received it, the delivery partner (the assigned driver, or partnerId) and the staff member.
 * - Payment status changes only when cashCollected is entered for an unpaid cash order.
 * - A second confirmation is refused (409).
 */
const confirmDelivered = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Booking not found');
  const input = handoverInput(req.body, 'receiverName');
  if (input.error) return sendError(res, 422, input.error);
  const { partnerId } = req.body;
  if (partnerId !== undefined && partnerId !== null && partnerId !== '' && !isUuid(partnerId)) return sendError(res, 422, 'Choose a delivery partner from the list');

  const t = await sequelize.transaction();
  const fail = async (code, message) => { await t.rollback(); return sendError(res, code, message); };
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking || !canAccessLocation(req, booking.locationId)) return fail(404, 'Booking not found');
    if (booking.status === 'delivered') {
      return fail(409, `Order ${booking.orderNumber} was already delivered${booking.deliveredAt ? ` on ${when(booking.deliveredAt)}` : ''}${booking.receivedBy ? ` to ${booking.receivedBy}` : ''}`);
    }
    if (booking.status !== 'out_for_delivery') {
      return fail(400, `Only an order that is out for delivery can be confirmed as delivered (this one is ${label(booking.status)})`);
    }

    const time = handoverTime(req.body.deliveredAt, booking);
    if (time.error) return fail(422, time.error);
    const cash = cashCheck(booking, req.body.cashCollected);
    if (cash.error) return fail(422, cash.error);

    let partner = booking.driverId;
    if (partnerId) {
      const driver = await User.findOne({ where: { id: partnerId, role: 'driver' }, transaction: t });
      if (!driver || (booking.locationId && driver.locationId && driver.locationId !== booking.locationId)) {
        return fail(422, 'Choose a delivery partner from this order\'s store');
      }
      partner = driver.id;
      booking.driverId = driver.id; // the partner who actually delivered it (filters and reports use this)
    }

    booking.status = 'delivered';
    booking.deliveredAt = time.at;
    booking.receivedBy = input.name;
    if (cash.amount !== null) booking.paymentStatus = 'paid';
    await booking.save({ transaction: t });
    // The amount due goes in the payments ledger (change handed back isn't revenue)
    if (cash.amount !== null) await recordPayment(booking, { amount: cash.due, method: 'cash', source: 'counter', collectedBy: req.user.id, note: `Cash at delivery (received ₹${cash.amount})` }, t);

    const event = { bookingId: booking.id, actorId: req.user.id, partnerId: partner || null };
    await BookingEvent.create({
      ...event, type: 'status', fromStatus: 'out_for_delivery', toStatus: 'delivered', note: input.note, receiverName: input.name,
    }, { transaction: t });
    if (cash.amount !== null) await BookingEvent.create({ ...event, type: 'cash_collected', amount: cash.amount }, { transaction: t });
    await t.commit();

    return sendSuccess(res, 200, `Order ${booking.orderNumber} delivered to ${input.name}`, {
      id: booking.id,
      status: booking.status,
      deliveredAt: booking.deliveredAt,
      receivedBy: booking.receivedBy,
      driverId: booking.driverId,
      paymentStatus: booking.paymentStatus,
    });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

/**
 * POST /api/v1/admin/bookings/:id/collect
 * Confirm an order waiting at the shop as collected. Body: { collectedBy, collectedAt?, note?, cashCollected? }
 * Records when, who collected it and the staff member who handed it over. A second confirmation is refused (409).
 */
const confirmCollected = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Booking not found');
  const input = handoverInput(req.body, 'collectedBy');
  if (input.error) return sendError(res, 422, input.error);

  const t = await sequelize.transaction();
  const fail = async (code, message) => { await t.rollback(); return sendError(res, code, message); };
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking || !canAccessLocation(req, booking.locationId)) return fail(404, 'Booking not found');
    if (booking.status === 'collected') {
      return fail(409, `Order ${booking.orderNumber} was already collected${booking.collectedAt ? ` on ${when(booking.collectedAt)}` : ''}${booking.collectedBy ? ` by ${booking.collectedBy}` : ''}`);
    }
    if (booking.status !== 'ready_for_pickup') {
      return fail(400, `Only an order that is ready for pickup at the shop can be confirmed as collected (this one is ${label(booking.status)})`);
    }

    const time = handoverTime(req.body.collectedAt, booking);
    if (time.error) return fail(422, time.error);
    const cash = cashCheck(booking, req.body.cashCollected);
    if (cash.error) return fail(422, cash.error);

    booking.status = 'collected';
    booking.collectedAt = time.at;
    booking.collectedBy = input.name;
    if (cash.amount !== null) booking.paymentStatus = 'paid';
    await booking.save({ transaction: t });
    if (cash.amount !== null) await recordPayment(booking, { amount: cash.due, method: 'cash', source: 'counter', collectedBy: req.user.id, note: `Cash at collection (received ₹${cash.amount})` }, t);

    const event = { bookingId: booking.id, actorId: req.user.id };
    await BookingEvent.create({
      ...event, type: 'status', fromStatus: 'ready_for_pickup', toStatus: 'collected', note: input.note, receiverName: input.name,
    }, { transaction: t });
    if (cash.amount !== null) await BookingEvent.create({ ...event, type: 'cash_collected', amount: cash.amount }, { transaction: t });
    await t.commit();

    return sendSuccess(res, 200, `Order ${booking.orderNumber} collected by ${input.name}`, {
      id: booking.id,
      status: booking.status,
      collectedAt: booking.collectedAt,
      collectedBy: booking.collectedBy,
      paymentStatus: booking.paymentStatus,
    });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

/**
 * POST /api/v1/admin/bookings/:id/correct-status  (admins only)
 * Undo a mistaken status, e.g. an order confirmed as delivered by mistake. Body: { status, reason }
 * Only the moves in ORDER_STATUS_CORRECTIONS are allowed. The handover details are cleared when a delivery or
 * collection is undone; payments are left as they are. Recorded in the history as a correction.
 */
const correctStatus = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Booking not found');
  const { status } = req.body;
  const reason = cleanText(req.body.reason);
  if (reason.length < 5 || reason.length > 255) return sendError(res, 422, 'Give a reason for the correction (5 to 255 characters)');

  const t = await sequelize.transaction();
  const fail = async (code, message) => { await t.rollback(); return sendError(res, code, message); };
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking || !canAccessLocation(req, booking.locationId)) return fail(404, 'Booking not found');
    const fromStatus = booking.status;
    if (!(ORDER_STATUS_CORRECTIONS[fromStatus] || []).includes(status)) {
      return fail(400, `A ${label(fromStatus)} order can't be corrected to ${label(status) || 'that status'}`);
    }

    if (fromStatus === 'delivered') { booking.deliveredAt = null; booking.receivedBy = null; }
    if (fromStatus === 'collected') { booking.collectedAt = null; booking.collectedBy = null; }
    booking.status = status;
    await booking.save({ transaction: t });
    await BookingEvent.create({ bookingId: booking.id, actorId: req.user.id, type: 'correction', fromStatus, toStatus: status, reason }, { transaction: t });
    await t.commit();

    return sendSuccess(res, 200, `Order ${booking.orderNumber} corrected to ${label(status)}`, { id: booking.id, status: booking.status });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

/**
 * PATCH /api/v1/admin/bookings/:id/process-step
 * The cleaning step of an order in process. Body: { step: received | cleaning | ironing | packing }
 * Any step can be chosen, also an earlier one. Recorded in the history; undoEventId undoes it right after.
 */
const changeProcessStep = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Booking not found');
  const step = req.body?.step;
  if (!PROCESS_STEPS.includes(step)) return sendError(res, 422, 'Choose a cleaning step');

  const t = await sequelize.transaction();
  const fail = async (code, message) => { await t.rollback(); return sendError(res, code, message); };
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking || !canAccessLocation(req, booking.locationId)) return fail(404, 'Booking not found');
    if (booking.status !== 'in_process') return fail(409, 'Only an order being cleaned has cleaning steps');
    const change = await setProcessStep(booking, step, req.user.id, t);
    let event = null;
    if (change.from !== step || change.garments.length) {
      event = await recordStaffEvent({ bookingId: booking.id, actorId: req.user.id, type: 'process_step', details: change }, t);
    }
    await t.commit();
    return sendSuccess(res, 200, 'Cleaning step updated', { id: booking.id, processStage: step, undoEventId: event?.id || null });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

/**
 * POST /api/v1/admin/bookings/:id/start-pickup
 * The pickup boy left to collect an accepted app order ("Out for pickup"). undoEventId undoes it right after.
 */
const startPickupByStaff = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Booking not found');
  const t = await sequelize.transaction();
  const fail = async (code, message) => { await t.rollback(); return sendError(res, code, message); };
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking || !canAccessLocation(req, booking.locationId)) return fail(404, 'Booking not found');
    const { error, event } = await startPickup(booking, req.user.id, t);
    if (error) return fail(...error);
    await t.commit();
    return sendSuccess(res, 200, 'Out for pickup', { id: booking.id, pickupStartedAt: booking.pickupStartedAt, undoEventId: event?.id || null });
  } catch (error) {
    if (!t.finished) await t.rollback();
    next(error);
  }
};

const UNDO_MS = 2 * 60 * 1000;

/**
 * POST /api/v1/admin/bookings/:id/undo
 * Takes back a wrong tap. Body: { eventId } (the undoEventId answered by the status or step change)
 * Only the person who made the change, within 2 minutes, and only while nothing else has happened to the order.
 * Handovers and cancellations (which record who and why, and may move money) can't be undone here: a wrong handover is
 * the owner's correction. A status undone is recorded as a correction, so the reports don't count the wrong tap.
 */
const undoChange = async (req, res, next) => {
  const eventId = req.body?.eventId;
  if (!isUuid(req.params.id) || !isUuid(eventId)) return sendError(res, 404, 'Booking not found');

  const t = await sequelize.transaction();
  const fail = async (code, message) => { await t.rollback(); return sendError(res, code, message); };
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking || !canAccessLocation(req, booking.locationId)) return fail(404, 'Booking not found');
    const event = await BookingEvent.findOne({ where: { id: eventId, bookingId: booking.id }, transaction: t });
    const isStep = event?.type === 'process_step' && !event.details?.undo;
    const isStart = event?.type === 'pickup_started' && !event.details?.undo;
    const isMove = event?.type === 'status' && event.fromStatus && !['delivered', 'collected', 'cancelled'].includes(event.toStatus);
    if (!event || event.actorId !== req.user.id || !(isStep || isStart || isMove)) return fail(403, 'This change can\'t be undone');
    if (Date.now() - new Date(event.created_at).getTime() > UNDO_MS) return fail(409, 'It\'s too late to undo this change');
    const later = await BookingEvent.count({ where: { bookingId: booking.id, id: { [Op.ne]: event.id }, created_at: { [Op.gte]: event.created_at } }, transaction: t });
    if (later || booking.status !== (isMove ? event.toStatus : isStart ? 'pickup_scheduled' : 'in_process')) return fail(409, 'The order has changed since, so this can\'t be undone');

    const base = { bookingId: booking.id, actorId: req.user.id };
    if (isMove) {
      booking.status = event.fromStatus;
      await booking.save({ transaction: t });
      await recordStaffEvent({ ...base, type: 'correction', fromStatus: event.toStatus, toStatus: event.fromStatus, details: { undo: true } }, t);
    } else if (isStart) {
      booking.pickupStartedAt = null;
      await booking.save({ transaction: t });
      await recordStaffEvent({ ...base, type: 'pickup_started', details: { undo: true } }, t);
    } else {
      await undoProcessStep(booking, event.details, req.user.id, t);
      await recordStaffEvent({ ...base, type: 'process_step', details: { from: event.details.to, to: event.details.from, undo: true } }, t);
    }
    await t.commit();
    return sendSuccess(res, 200, 'Change undone', { id: booking.id, status: booking.status });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

/**
 * GET /api/v1/admin/bookings/status-counts
 * Number of orders in each status, counted in the database with the same filters as the order lists
 * (store, search, order date, delivery partner, order type). Every status is present (0 when none).
 * byType: the same filters in every status, but for both order types (the Orders page's Online / Offline switch).
 * stages: { new, accepted } with the same filters, the asked order type included (see staffOrderFilters ?stage=).
 * due: { today, late }, each the open orders per status whose pickup or due date is today / has passed; store orders
 * still confirmed (not started) are counted apart, as confirmed_offline.
 * A ?stage= or ?due= is ignored, so the tab counts never depend on the open tab.
 */
const statusCounts = async (req, res, next) => {
  try {
    const { where, error } = staffOrderFilters(req, { stage: false });
    if (error) return sendError(res, 422, error);
    const anyType = { ...where };
    delete anyType.orderType;
    const rows = await Booking.findAll({
      where: anyType,
      attributes: ['status', [col('order_type'), 'type'], [fn('COUNT', col('id')), 'count'],
        [literal(`COUNT(*) FILTER (WHERE ${dueSql('today')})`), 'dueToday'], [literal(`COUNT(*) FILTER (WHERE ${dueSql('late')})`), 'late']],
      group: ['status', col('order_type')],
      raw: true,
    });
    const counts = Object.fromEntries(STATUSES.map(s => [s, 0]));
    const byType = { online: 0, offline: 0 };
    const stages = { new: 0, accepted: 0 };
    const due = { today: {}, late: {} };
    for (const r of rows) {
      const n = Number(r.count);
      if (r.type in byType) byType[r.type] += n;
      if (!where.orderType || r.type === where.orderType) {
        counts[r.status] = (counts[r.status] || 0) + n;
        const step = r.status === 'confirmed' && r.type === 'offline' ? 'confirmed_offline' : r.status;
        due.today[step] = (due.today[step] || 0) + Number(r.dueToday);
        due.late[step] = (due.late[step] || 0) + Number(r.late);
        const stage = stageOf(r.status, r.type);
        if (stage) stages[stage] += n;
      }
    }
    return sendSuccess(res, 200, 'Status counts fetched', { counts, total: Object.values(counts).reduce((a, b) => a + b, 0), byType, stages, due });
  } catch (error) {
    next(error);
  }
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * GET /api/v1/admin/bookings/summary
 * The Orders page figures for the picked store (a branch manager's own store), in India time:
 * - today: orders placed today, in all and per type
 * - yesterday: orders placed yesterday up to this time of day (for a fair "vs yesterday" trend)
 * - inProcess, ready (ready + ready for pickup at the shop): orders waiting at those steps now, whenever placed
 * - completedToday: orders delivered or collected today
 */
const orderSummary = async (req, res, next) => {
  try {
    const scope = locationFilter(req);
    const now = new Date();
    const todayStart = startOfIndiaDay(now);
    const placed = async (from, to) => {
      const rows = await Booking.findAll({
        where: { ...scope, created_at: { [Op.gte]: from, [Op.lt]: to } },
        attributes: [[col('order_type'), 'type'], [fn('COUNT', col('id')), 'count']],
        group: [col('order_type')],
        raw: true,
      });
      const byType = { online: 0, offline: 0 };
      for (const r of rows) if (r.type in byType) byType[r.type] += Number(r.count);
      return { total: byType.online + byType.offline, ...byType };
    };
    const today = await placed(todayStart, new Date(now.getTime() + 60 * 1000));
    const yesterday = await placed(new Date(todayStart.getTime() - DAY_MS), new Date(now.getTime() - DAY_MS));

    const waiting = await Booking.findAll({
      where: { ...scope, status: ['in_process', 'ready', 'ready_for_pickup'] },
      attributes: ['status', [fn('COUNT', col('id')), 'count']],
      group: ['status'],
      raw: true,
    });
    const n = (status) => Number(waiting.find(r => r.status === status)?.count || 0);
    const completedToday = await Booking.count({
      where: {
        ...scope,
        [Op.or]: [
          { status: 'delivered', deliveredAt: { [Op.gte]: todayStart } },
          { status: 'collected', collectedAt: { [Op.gte]: todayStart } },
        ],
      },
    });

    return sendSuccess(res, 200, 'Order summary fetched', {
      today, yesterday, inProcess: n('in_process'), ready: n('ready') + n('ready_for_pickup'), completedToday, asOf: now.toISOString(),
    });
  } catch (error) {
    next(error);
  }
};

// ===== Edit an order's dates (the order card's pencil) =====

const INDIA_TZ = TIME_ZONE;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const BEFORE_PICKUP = ['pending', 'confirmed', 'pickup_scheduled']; // an app order not picked up yet
const FINISHED = ['delivered', 'collected', 'cancelled'];
// Fields the order history records together (see reschedule)
const SCHEDULE_PAIRS = [['pickupDate', 'timeSlotId'], ['dueDate', 'dueTime']];

/** May an active slot be used at this store? Same rule as the pickup slot lists (pickup-availability listSlots). */
const slotAtStore = async (slot, locationId, transaction) => {
  if (!locationId) return true;
  const own = await LocationTimeSlot.findOne({ where: { locationId, timeSlotId: slot.id }, transaction });
  if (own) return own.maxBookings > 0; // 0 = closed at this store
  return slot.allLocations; // not assigned to this store
};

/**
 * PATCH /api/v1/admin/bookings/:id/schedule  (owner, manager, counter staff)
 * Body: { pickupDate?, timeSlotId?, dueDate?, dueTime?, note? }
 * - pickupDate (YYYY-MM-DD, today or later, India time) / timeSlotId: only an app order not picked up yet
 *   (pending, confirmed, pickup_scheduled). The slot must be active and offered at the order's store; staff may
 *   overbook it (no capacity check, unlike the customer's booking).
 * - dueDate (YYYY-MM-DD; null clears it and the time): saved as estimatedDeliveryDate (the customer app, invoices
 *   and tags read it). Not before the day the order was placed nor before its pickup date.
 * - dueTime ("HH:MM", 24-hour; null clears it): needs a due date.
 * A delivered, collected or cancelled order can't be changed (409). Recorded in the order history as
 * 'rescheduled' with details { from, to }: the pickup (pickupDate, timeSlotId, timeSlot label) and / or the due
 * (dueDate, dueTime), each in full when any part of it changed. Returns the order as a staff list row.
 */
const reschedule = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Booking not found');
  const body = req.body || {};
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;
  if (!has('pickupDate') && !has('timeSlotId') && !has('dueDate') && !has('dueTime')) return sendError(res, 422, 'Send a pickup date or slot, or a due date or time');

  if (has('pickupDate') && !isDay(body.pickupDate)) return sendError(res, 422, 'Enter the pickup date as YYYY-MM-DD');
  if (has('timeSlotId') && !isUuid(body.timeSlotId)) return sendError(res, 422, 'Choose a time slot');
  if (has('dueDate') && body.dueDate !== null && !isDay(body.dueDate)) return sendError(res, 422, 'Enter the due date as YYYY-MM-DD');
  const dueTimeIn = has('dueTime') ? (body.dueTime === null || body.dueTime === '' ? null : body.dueTime) : undefined;
  if (dueTimeIn && !(typeof dueTimeIn === 'string' && HHMM.test(dueTimeIn))) return sendError(res, 422, 'Enter the due time as HH:MM (24-hour)');
  const note = cleanText(body.note);
  if (note.length > 500) return sendError(res, 422, 'Notes can be at most 500 characters');

  const t = await sequelize.transaction();
  const fail = async (code, message) => { await t.rollback(); return sendError(res, code, message); };
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking || !canAccessLocation(req, booking.locationId)) return fail(404, 'Booking not found');
    if (FINISHED.includes(booking.status)) return fail(409, `Order ${booking.orderNumber} is ${label(booking.status)}: its dates can't be changed`);

    // Only what differs from the order counts as a change (a form may send the current values back)
    const pickupChanged = has('pickupDate') && body.pickupDate !== booking.pickupDate;
    const slotChanged = has('timeSlotId') && body.timeSlotId !== booking.timeSlotId;
    const dueChanged = has('dueDate') && (body.dueDate || null) !== (booking.estimatedDeliveryDate || null);
    if ((pickupChanged || slotChanged) && !(booking.orderType === 'online' && BEFORE_PICKUP.includes(booking.status))) {
      return fail(409, 'The pickup can only be changed for an app order that hasn\'t been picked up yet');
    }

    if (pickupChanged && body.pickupDate < dayIn(new Date(), INDIA_TZ)) return fail(422, 'The pickup date can\'t be in the past');
    let slot = null;
    if (slotChanged) {
      slot = await TimeSlot.findByPk(body.timeSlotId, { transaction: t });
      if (!slot || !slot.isActive) return fail(422, 'Choose an active time slot');
      if (!(await slotAtStore(slot, booking.locationId, t))) return fail(422, 'This time slot isn\'t offered at the order\'s store');
    }

    const pickupDate = pickupChanged ? body.pickupDate : booking.pickupDate;
    const dueDate = dueChanged ? body.dueDate : booking.estimatedDeliveryDate;
    // Clearing the due date clears its time too (unless a time was sent, which needs a date)
    const dueTime = dueTimeIn !== undefined ? dueTimeIn : (dueChanged && !dueDate ? null : booking.dueTime);
    if (dueTime && !dueDate) return fail(422, 'Set a due date for the due time');
    if (dueChanged && dueDate) {
      const placed = booking.get('created_at') ? dayIn(new Date(booking.get('created_at')), INDIA_TZ) : null;
      if (placed && dueDate < placed) return fail(422, 'The due date can\'t be before the order was placed');
    }
    if ((dueChanged || pickupChanged) && dueDate && pickupDate && dueDate < pickupDate) {
      return fail(422, dueChanged ? 'The due date can\'t be before the pickup date' : 'The new pickup date is after the due date: change the due date too');
    }

    // What changed, for the history (and nothing to save when nothing did)
    const before = { pickupDate: booking.pickupDate, timeSlotId: booking.timeSlotId, dueDate: booking.estimatedDeliveryDate, dueTime: booking.dueTime };
    const after = { pickupDate: pickupDate || null, timeSlotId: slot ? slot.id : booking.timeSlotId, dueDate: dueDate || null, dueTime: dueTime || null };
    const changed = Object.keys(after).filter(k => (before[k] || null) !== (after[k] || null));
    if (!changed.length) {
      await t.rollback();
      return sendSuccess(res, 200, 'Nothing changed', await loadStaffCard(booking.id));
    }
    // The history gets each pair whole (pickup date + slot, due date + time) when any part of it changed, so a
    // time-only change still shows its date ("Due 21 Dec → 21 Dec, 4 PM", not "Due not set → 4 PM")
    const from = {};
    const to = {};
    for (const pair of SCHEDULE_PAIRS) {
      if (!pair.some(k => changed.includes(k))) continue;
      for (const k of pair) { from[k] = before[k] || null; to[k] = after[k] || null; }
    }
    if ('timeSlotId' in from) {
      const old = before.timeSlotId ? await TimeSlot.findByPk(before.timeSlotId, { attributes: ['label'], transaction: t }) : null;
      from.timeSlot = old?.label || null;
      to.timeSlot = slot ? slot.label : from.timeSlot; // no new slot: the same one
    }

    booking.pickupDate = after.pickupDate;
    booking.timeSlotId = after.timeSlotId;
    booking.estimatedDeliveryDate = after.dueDate;
    booking.dueTime = after.dueTime;
    await booking.save({ transaction: t });
    await recordStaffEvent({
      bookingId: booking.id, actorId: req.user.id, type: 'rescheduled', note: note || null, details: { from, to },
    }, t);
    await t.commit();

    return sendSuccess(res, 200, `Order ${booking.orderNumber} dates updated`, await loadStaffCard(booking.id));
  } catch (error) {
    // The answer (loadStaffCard) is read after the commit / rollback above: a failure there must still reach the
    // error handler, not fail again on rolling back a finished transaction
    if (!t.finished) await t.rollback();
    next(error);
  }
};

module.exports = { startPickupByStaff, changeProcessStep, undoChange, confirmDelivered, confirmCollected, correctStatus, statusCounts, orderSummary, reschedule };
