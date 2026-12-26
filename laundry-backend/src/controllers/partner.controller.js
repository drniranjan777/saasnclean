const { sequelize } = require('../config/db');
const { Booking, BookingItem } = require('../models/booking.model');
const BookingEvent = require('../models/booking-event.model');
const { Item, Category } = require('../models/category.model');
const { Service, Invoice, BookingGarment } = require('../models/billing.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid } = require('../utils/location-scope');
const { defaultPrice, resolveService } = require('../services/garment.service');
const { recordPayment, paymentSummary } = require('../services/payment-ledger.service');
const { toPaise, fromPaise, isAmount } = require('../utils/money');

/**
 * Pickup & delivery partner app extras: services and garment list for pickups, recording what was collected,
 * the delivery's invoice and balance, and collecting a pending balance (cash or UPI).
 */
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const clean = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const PICKUP_STATUSES = ['pending', 'confirmed', 'pickup_scheduled', 'picked_up'];

/** GET /drivers/catalogue — active services and garment items (no prices: partners don't price garments) */
const getCatalogue = async (req, res, next) => {
  try {
    const [services, items] = await Promise.all([
      Service.findAll({ where: { isActive: true }, attributes: ['id', 'name', 'code', 'icon', 'isDefault'], order: [['sortOrder', 'ASC'], ['name', 'ASC']] }),
      Item.findAll({
        where: { isActive: true, perKg: false }, // partners count pieces; the store weighs what is billed by kg
        attributes: ['id', 'name', 'icon', 'imageUrl', 'categoryId'],
        include: [{ model: Category, as: 'category', attributes: ['id', 'name'] }],
        order: [['name', 'ASC']],
      }),
    ]);
    return sendSuccess(res, 200, 'Catalogue', {
      services,
      items: items.map(i => ({ id: i.id, name: i.name, icon: i.icon, imageUrl: i.imageUrl, category: i.category?.name || null })),
    });
  } catch (error) {
    next(error);
  }
};

const lockAssigned = async (req, t) => {
  if (!isUuid(req.params.id)) throw fail(404, 'Booking not found or not assigned to you');
  const booking = await Booking.findOne({ where: { id: req.params.id, driverId: req.user.id }, lock: t.LOCK.UPDATE, transaction: t });
  if (!booking) throw fail(404, 'Booking not found or not assigned to you');
  return booking;
};

const run = (fn) => async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const out = await fn(req, t);
    await t.commit();
    return sendSuccess(res, out.status || 200, out.message, out.data);
  } catch (error) {
    await t.rollback();
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    return next(error);
  }
};

/**
 * PUT /drivers/orders/:id/pickup-items { items: [{ itemId?, name?, serviceId?, quantity, remarks? }] }
 * Records what the partner collected on the same order (never a new one). It sets absolute counts, so a retry
 * or a repeated tap gives the same result. Lines already on the order get their pickup count; new garments
 * are added as lines with 0 ordered (priced at the store after counting).
 */
const savePickupItems = run(async (req, t) => {
  const lines = Array.isArray(req.body?.items) ? req.body.items : null;
  if (!lines || !lines.length) throw fail(422, 'Add at least one garment');
  if (lines.length > 100) throw fail(422, 'Too many lines');
  const booking = await lockAssigned(req, t);
  if (!PICKUP_STATUSES.includes(booking.status)) throw fail(409, 'The pickup is already with the store');

  const defaultService = await resolveService(null, t);
  const items = await BookingItem.findAll({ where: { bookingId: booking.id }, transaction: t });
  const touched = new Set();
  let pieces = 0;
  for (const l of lines) {
    const qty = Number(l.quantity);
    if (!Number.isInteger(qty) || qty < 0 || qty > 500) throw fail(422, 'Each quantity must be a whole number from 0 to 500');
    if (l.itemId && !isUuid(l.itemId)) throw fail(422, 'Invalid garment');
    const serviceId = l.serviceId ? await resolveService(l.serviceId, t) : defaultService;
    let name = clean(l.name, 120);
    if (l.itemId) {
      const item = await Item.findByPk(l.itemId, { attributes: ['id', 'name'], transaction: t });
      if (!item) throw fail(404, 'Garment not found');
      name = name || item.name;
    }
    if (!name) throw fail(422, 'Name each garment');
    const remarks = clean(l.remarks, 255) || null;
    // Same garment and service as a line already on the order: update its pickup count
    const match = items.find(i => !touched.has(i.id) && ((l.itemId && i.itemId === l.itemId) || (!l.itemId && !i.itemId && i.name.toLowerCase() === name.toLowerCase()))
      && (i.serviceId || defaultService) === serviceId);
    if (match) {
      match.pickupQuantity = qty;
      if (!match.serviceId) match.serviceId = serviceId;
      if (remarks) match.itemNote = remarks;
      await match.save({ transaction: t });
      touched.add(match.id);
    } else if (qty > 0) {
      const price = await defaultPrice({ itemId: l.itemId || null, serviceId, locationId: booking.locationId }, t);
      const created = await BookingItem.create({
        bookingId: booking.id, itemId: l.itemId || null, serviceId, name, quantity: 0, price: fromPaise(toPaise(price ?? 0)), lineTotal: 0,
        pickupQuantity: qty, itemNote: remarks,
      }, { transaction: t });
      items.push(created);
      touched.add(created.id);
    }
    pieces += qty;
  }
  // Lines on the order the partner didn't list were not collected
  for (const i of items) {
    if (!touched.has(i.id) && i.pickupQuantity !== 0) {
      i.pickupQuantity = 0;
      await i.save({ transaction: t });
    }
  }
  await BookingEvent.create({
    bookingId: booking.id, actorId: req.user.id, type: 'pickup_items', itemCount: pieces,
    details: { lines: items.filter(i => touched.has(i.id)).map(i => ({ name: i.name, serviceId: i.serviceId, pickup: i.pickupQuantity, ordered: i.quantity })) },
  }, { transaction: t });
  return { message: `${pieces} piece${pieces === 1 ? '' : 's'} recorded`, data: { pieces, items: items.map(i => ({ id: i.id, name: i.name, serviceId: i.serviceId, ordered: i.quantity, pickup: i.pickupQuantity, remarks: i.itemNote })) } };
});

/** GET /drivers/orders/:id/summary — invoice, garments and payment position for the delivery */
const orderSummary = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 404, 'Booking not found or not assigned to you');
    const booking = await Booking.findOne({ where: { id: req.params.id, driverId: req.user.id } });
    if (!booking) return sendError(res, 404, 'Booking not found or not assigned to you');
    const [invoice, garments, items] = await Promise.all([
      Invoice.findOne({ where: { bookingId: booking.id, status: 'issued' }, attributes: ['id', 'invoiceNumber', 'total', 'issuedAt'] }),
      BookingGarment.count({ where: { bookingId: booking.id } }),
      BookingItem.findAll({ where: { bookingId: booking.id }, attributes: ['quantity', 'pickupQuantity', 'receivedQuantity'] }),
    ]);
    const pieces = items.reduce((s, i) => s + (i.receivedQuantity ?? i.pickupQuantity ?? i.quantity ?? 0), 0);
    return sendSuccess(res, 200, 'Order summary', {
      id: booking.id, orderNumber: booking.orderNumber, status: booking.status, invoice, totalGarments: garments || pieces,
      paymentMethod: booking.paymentMethod, ...paymentSummary(booking), deliveryNote: booking.customerNote || booking.notes || null,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /drivers/orders/:id/payments { amount, method: 'cash' | 'upi', reference?, requestId? }
 * Collect a pending balance at the door (before marking delivered). UPI needs the transaction reference.
 * requestId makes a retried submit return the first record.
 */
const collectPayment = run(async (req, t) => {
  const { amount, method, reference, requestId } = req.body || {};
  const booking = await lockAssigned(req, t);
  if (!['ready', 'out_for_delivery'].includes(booking.status)) throw fail(409, 'Collect payment on a delivery that is ready or out for delivery');
  if (!['cash', 'upi'].includes(method)) throw fail(422, 'Method must be cash or upi');
  if (method === 'upi' && !(typeof reference === 'string' && reference.trim().length >= 4)) throw fail(422, 'Enter the UPI transaction reference');
  if (!isAmount(amount, 1000000) || !(toPaise(amount) > 0)) throw fail(422, 'Enter the amount collected');
  const summary = paymentSummary(booking);
  if (toPaise(amount) > toPaise(summary.balanceDue)) throw fail(422, summary.balanceDue > 0 ? `Only ₹${summary.balanceDue} is due` : 'Nothing is due on this order');
  const result = await recordPayment(booking, {
    amount, method, source: 'driver', reference: reference?.trim() || null, collectedBy: req.user.id,
    gatewayPaymentId: typeof requestId === 'string' && requestId.length >= 8 ? `req_${requestId.slice(0, 50)}` : null,
  }, t);
  if (!result.duplicate) {
    await BookingEvent.create({ bookingId: booking.id, actorId: req.user.id, type: 'cash_collected', amount: fromPaise(toPaise(amount)), note: method === 'upi' ? `UPI ${reference.trim()}` : 'Cash' }, { transaction: t });
  }
  return { status: result.duplicate ? 200 : 201, message: result.duplicate ? 'Already recorded' : `₹${fromPaise(toPaise(amount))} collected`, data: result.summary };
});

/** GET /drivers/orders/:id/invoice-link — printable / shareable invoice for the customer at the door */
const invoiceLink = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 404, 'Booking not found or not assigned to you');
    const booking = await Booking.findOne({ where: { id: req.params.id, driverId: req.user.id }, attributes: ['id'] });
    if (!booking) return sendError(res, 404, 'Booking not found or not assigned to you');
    const invoice = await Invoice.findOne({ where: { bookingId: booking.id, status: 'issued' } });
    if (!invoice) return sendError(res, 404, 'The store hasn\'t issued the invoice yet');
    const { invoiceLink: link } = require('./billing.controller');
    return sendSuccess(res, 200, 'Invoice link', { invoiceNumber: invoice.invoiceNumber, url: link(req, invoice.id, { size: req.query.size }) });
  } catch (error) {
    next(error);
  }
};

module.exports = { getCatalogue, savePickupItems, orderSummary, collectPayment, invoiceLink };
