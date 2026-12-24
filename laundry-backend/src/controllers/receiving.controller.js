const { Op } = require('sequelize');
const { searchDigits } = require('../utils/phone');
const { sequelize } = require('../config/db');
const { Booking, BookingItem } = require('../models/booking.model');
const BookingEvent = require('../models/booking-event.model');
const User = require('../models/user.model');
const { Location } = require('../models/location.model');
const { BookingGarment, Service } = require('../models/billing.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid, canAccessLocation, locationFilter } = require('../utils/location-scope');
const { canChangeStatus } = require('../utils/helpers');
const { MGMT } = require('../utils/roles');
const { getEffectiveSettings } = require('../services/invoice-settings.service');
const { defaultPrice, resolveService } = require('../services/garment.service');
const { fromPaise, toPaise } = require('../utils/money');

/**
 * Branch receiving: the store counts the clothes a partner brings in (or a customer drops off) against what
 * was collected, records any difference with a reason, and moves the order to "received at branch"
 * (in_process). Original order and pickup quantities are never overwritten.
 */
const RECEIVABLE = ['pending', 'confirmed', 'pickup_scheduled', 'picked_up', 'in_process'];
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const clean = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

const SUMMARY_ATTRS = ['id', 'orderNumber', 'invoiceNumber', 'status', 'orderType', 'bookingType', 'orderSource', 'customerName', 'customerPhone',
  'pickupDate', 'locationId', 'verificationStatus', 'pricingStatus', 'receivedAt', 'total', 'driverId', 'created_at'];

/**
 * GET /admin/receiving/search?q=
 * Find an order by order number, mobile, customer name, invoice number, garment tag or line barcode.
 * With no q: orders waiting to be received (picked up / at the store, not verified yet) and unapproved differences.
 */
const search = async (req, res, next) => {
  try {
    const q = clean(req.query.q, 60);
    const scope = locationFilter(req);
    let where;
    if (!q) {
      where = {
        ...scope,
        [Op.or]: [
          // store orders were counted at the counter when they were made
          { status: ['picked_up', 'in_process'], verificationStatus: null, orderType: 'online' },
          { verificationStatus: 'discrepancy' },
        ],
      };
    } else {
      const ids = new Set();
      const tag = await BookingGarment.findOne({ where: { tagNumber: q.toUpperCase() }, attributes: ['bookingId'] });
      if (tag) ids.add(tag.bookingId);
      const line = await BookingItem.findOne({ where: { barcode: q }, attributes: ['bookingId'] });
      if (line) ids.add(line.bookingId);
      const digits = q.replace(/\D/g, '');
      where = {
        ...scope,
        [Op.or]: [
          { orderNumber: q.replace(/^#/, '') },
          { invoiceNumber: { [Op.iLike]: q } },
          { customerName: { [Op.iLike]: `%${q}%` } },
          ...(digits.length >= 4 ? [{ customerPhone: { [Op.like]: `%${searchDigits(q)}%` } }] : []),
          ...(ids.size ? [{ id: [...ids] }] : []),
        ],
      };
    }
    const rows = await Booking.findAll({
      where,
      attributes: SUMMARY_ATTRS,
      include: [{ model: Location, as: 'location', attributes: ['id', 'name', 'code'] }],
      order: [['created_at', 'DESC']],
      limit: 25,
    });
    return sendSuccess(res, 200, 'Orders found', rows);
  } catch (error) {
    next(error);
  }
};

/**
 * What the partner reported at pickup: the piece count from the latest picked_up event (the partner can edit the
 * pickup until it is handed to the store), and the latest note and photo given (an edit may not repeat them).
 */
const pickupReport = async (bookingId) => {
  const events = await BookingEvent.findAll({
    where: { bookingId, toStatus: 'picked_up' },
    include: [{ model: User, as: 'actor', attributes: ['id', 'name'] }],
    order: [['created_at', 'DESC']],
  });
  if (!events.length) return null;
  const [latest] = events;
  return {
    count: latest.itemCount,
    note: events.find(e => e.note)?.note || null,
    photoUrl: events.find(e => e.photoUrl)?.photoUrl || null,
    by: latest.actor?.name || null,
    at: latest.get('created_at'),
    edited: events.length > 1,
  };
};

/** GET /admin/receiving/:id — the verification sheet for an order */
const getSheet = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Order not found');
  try {
    const booking = await Booking.findByPk(req.params.id, {
      attributes: SUMMARY_ATTRS.concat(['customerNote', 'notes', 'receivedById']),
      include: [{ model: Location, as: 'location', attributes: ['id', 'name', 'code'] }],
    });
    if (!booking || !canAccessLocation(req, booking.locationId)) return sendError(res, 404, 'Order not found');
    const [items, services, report, settings, garmentCount, history] = await Promise.all([
      BookingItem.findAll({ where: { bookingId: booking.id }, order: [['created_at', 'ASC']] }),
      Service.findAll({ where: { isActive: true }, order: [['sortOrder', 'ASC']] }),
      pickupReport(booking.id),
      getEffectiveSettings(booking.locationId),
      BookingGarment.count({ where: { bookingId: booking.id } }),
      BookingEvent.findAll({ where: { bookingId: booking.id, type: ['received', 'discrepancy_approved'] }, include: [{ model: User, as: 'actor', attributes: ['id', 'name'] }], order: [['created_at', 'ASC']] }),
    ]);
    return sendSuccess(res, 200, 'Receiving sheet', {
      booking,
      items: items.map(i => ({ ...i.toJSON(), expected: i.pickupQuantity ?? i.quantity })),
      services,
      pickupReport: report,
      requireApproval: settings.receiving?.requireDiscrepancyApproval !== false,
      garmentCount,
      history,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /admin/receiving/:id/verify
 * { lines: [{ bookingItemId, receivedQuantity, condition?, note?, reason? }],
 *   extra: [{ itemId?, name, serviceId?, receivedQuantity, condition?, note?, reason? }], note? }
 * Every line must be counted. A count that differs from the pickup count (or an extra piece) needs a reason.
 */
const verify = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Order not found');
  const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
  const extra = Array.isArray(req.body?.extra) ? req.body.extra : [];
  const note = clean(req.body?.note, 500);
  const t = await sequelize.transaction();
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking || !canAccessLocation(req, booking.locationId)) throw fail(404, 'Order not found');
    if (!RECEIVABLE.includes(booking.status)) throw fail(409, `A ${booking.status.replace(/_/g, ' ')} order can't be received`);
    if (['verified', 'approved'].includes(booking.verificationStatus)) throw fail(409, `Order ${booking.orderNumber} was already received`);

    const items = await BookingItem.findAll({ where: { bookingId: booking.id }, transaction: t });
    const byId = new Map(lines.filter(l => isUuid(l?.bookingItemId)).map(l => [l.bookingItemId, l]));
    const uncounted = items.filter(i => !byId.has(i.id));
    if (uncounted.length) throw fail(422, `Count every line: ${uncounted.map(i => i.name).join(', ')}`);
    if (byId.size !== lines.length || [...byId.keys()].some(id => !items.find(i => i.id === id))) throw fail(422, 'A line doesn\'t belong to this order');

    const report = [];
    let received = 0;
    for (const item of items) {
      const l = byId.get(item.id);
      const qty = Number(l.receivedQuantity);
      if (!Number.isInteger(qty) || qty < 0 || qty > 1000) throw fail(422, `Enter the pieces received for ${item.name} (0 to 1000)`);
      const expected = item.pickupQuantity ?? item.quantity;
      const reason = clean(l.reason, 255);
      if (qty !== expected && reason.length < 3) throw fail(422, `${item.name}: ${qty} received but ${expected} expected. Give a reason.`);
      item.receivedQuantity = qty;
      item.receiveCondition = clean(l.condition, 60) || null;
      item.receiveNote = clean(l.note, 500) || null;
      await item.save({ transaction: t });
      received += qty;
      report.push({ name: item.name, ordered: item.quantity, pickup: item.pickupQuantity, expected, received: qty, difference: qty - expected, reason: reason || null, condition: item.receiveCondition });
    }

    const defaultService = await resolveService(null, t);
    for (const x of extra) {
      const qty = Number(x?.receivedQuantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > 1000) throw fail(422, 'Extra pieces need a count from 1 to 1000');
      const reason = clean(x.reason, 255);
      if (reason.length < 3) throw fail(422, 'Give a reason for pieces that weren\'t on the pickup');
      const serviceId = x.serviceId ? await resolveService(x.serviceId, t) : defaultService;
      let name = clean(x.name, 120);
      if (x.itemId && isUuid(x.itemId)) {
        const { Item } = require('../models/category.model');
        const it = await Item.findByPk(x.itemId, { transaction: t });
        if (!it) throw fail(404, 'Item not found');
        name = name || it.name;
      }
      if (!name) throw fail(422, 'Name the extra piece');
      const price = await defaultPrice({ itemId: isUuid(x.itemId) ? x.itemId : null, serviceId, locationId: booking.locationId }, t);
      const created = await BookingItem.create({
        bookingId: booking.id, itemId: isUuid(x.itemId) ? x.itemId : null, serviceId, name,
        quantity: 0, price: fromPaise(toPaise(price ?? 0)), lineTotal: 0, pickupQuantity: 0, receivedQuantity: qty,
        receiveCondition: clean(x.condition, 60) || null, receiveNote: clean(x.note, 500) || null,
      }, { transaction: t });
      received += qty;
      report.push({ name: created.name, ordered: 0, pickup: 0, expected: 0, received: qty, difference: qty, reason, condition: created.receiveCondition, extra: true });
    }

    const discrepancies = report.filter(r => r.difference !== 0);
    const settings = await getEffectiveSettings(booking.locationId, t);
    const needsApproval = discrepancies.length > 0 && settings.receiving?.requireDiscrepancyApproval !== false;
    booking.receivedAt = new Date();
    booking.receivedById = req.user.id;
    booking.verificationStatus = discrepancies.length ? (needsApproval ? 'discrepancy' : 'approved') : 'verified';
    const unbilled = booking.bookingType === 'bulk_pickup' && !(toPaise(booking.total) > 0);
    if ((discrepancies.length || unbilled) && booking.pricingStatus !== 'finalized') booking.pricingStatus = 'pending';
    const fromStatus = booking.status;
    if (fromStatus !== 'in_process' && canChangeStatus(fromStatus, 'in_process')) booking.status = 'in_process';
    await booking.save({ transaction: t });

    await BookingEvent.create({
      bookingId: booking.id, actorId: req.user.id, type: 'received', itemCount: received, note: note || null,
      reason: discrepancies.length ? `${discrepancies.length} line${discrepancies.length === 1 ? '' : 's'} differ from the pickup` : null,
      details: { lines: report, discrepancies: discrepancies.length },
    }, { transaction: t });
    if (booking.status !== fromStatus) {
      await BookingEvent.create({ bookingId: booking.id, actorId: req.user.id, type: 'status', fromStatus, toStatus: booking.status, note: 'Received at branch' }, { transaction: t });
    }
    await t.commit();
    return sendSuccess(res, 200, discrepancies.length
      ? `Received ${received} piece${received === 1 ? '' : 's'} with ${discrepancies.length} difference${discrepancies.length === 1 ? '' : 's'}${needsApproval ? ' (waiting for approval)' : ''}`
      : `Received ${received} piece${received === 1 ? '' : 's'}; all match`, {
      id: booking.id, status: booking.status, verificationStatus: booking.verificationStatus, pricingStatus: booking.pricingStatus, received, lines: report,
    });
  } catch (error) {
    await t.rollback();
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    next(error);
  }
};

/**
 * POST /admin/receiving/:id/approve { note? } — the owner or the store's manager approves the recorded differences.
 * Counter and Workshop Staff count bags but don't approve a difference (the route refuses them too).
 */
const approve = async (req, res, next) => {
  if (!MGMT.includes(req.user?.role)) return sendError(res, 403, 'Only the owner or the branch manager can approve a difference');
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Order not found');
  const t = await sequelize.transaction();
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking || !canAccessLocation(req, booking.locationId)) throw fail(404, 'Order not found');
    if (booking.verificationStatus !== 'discrepancy') throw fail(409, 'There is no difference waiting for approval');
    booking.verificationStatus = 'approved';
    await booking.save({ transaction: t });
    await BookingEvent.create({ bookingId: booking.id, actorId: req.user.id, type: 'discrepancy_approved', note: clean(req.body?.note, 500) || null }, { transaction: t });
    await t.commit();
    return sendSuccess(res, 200, 'Differences approved', { id: booking.id, verificationStatus: booking.verificationStatus });
  } catch (error) {
    await t.rollback();
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    next(error);
  }
};

module.exports = { search, getSheet, verify, approve };
