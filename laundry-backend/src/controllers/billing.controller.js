const { sequelize } = require('../config/db');
const { Booking, BookingItem } = require('../models/booking.model');
const { Item } = require('../models/category.model');
const { Location } = require('../models/location.model');
const { BookingGarment, GarmentEvent, Invoice, Service } = require('../models/billing.model');
const User = require('../models/user.model');
const { sendSuccess, sendError } = require('../utils/response');
const { isUuid, canAccessLocation, locationFilter } = require('../utils/location-scope');
const garments = require('../services/garment.service');
const invoices = require('../services/invoice.service');
const { listInvoices: invoiceList } = require('../services/invoice-list.service');
const ledger = require('../services/payment-ledger.service');
const print = require('../services/print.service');
const { refundToWallet } = require('./wallet.controller');
const { toPaise, fromPaise, isAmount } = require('../utils/money');
const { canSetGarmentStatus } = require('../utils/roles');

const { baseUrl } = require('../utils/base-url');
const invoiceLink = (req, invoiceId, { size, print: autoPrint } = {}, ttl = '30m') => {
  const token = print.signPrintLink({ t: 'inv', id: invoiceId }, ttl);
  const q = new URLSearchParams({ ...(size ? { size } : {}), ...(autoPrint ? { print: '1' } : {}), ...(req.query?.lang === 'ar' ? { lang: 'ar' } : {}) }).toString();
  return `${baseUrl(req)}/api/v1/print/invoice/${token}${q ? `?${q}` : ''}`;
};
const tagsUrl = (req, payload, { size, print: autoPrint } = {}) => {
  const token = print.signPrintLink(payload, '30m');
  const q = new URLSearchParams({ ...(size ? { size } : {}), ...(autoPrint ? { print: '1' } : {}) }).toString();
  return `${baseUrl(req)}/api/v1/print/tags/${token}${q ? `?${q}` : ''}`;
};
const tagsLink = (req, bookingId, garmentIds, opts) => tagsUrl(req, { t: 'tags', b: bookingId, g: garmentIds || null }, opts);
/** Tags of a counter bill that isn't saved yet: the garments with these sequences */
const draftTagsLink = (req, draftId, sequences, opts) => tagsUrl(req, { t: 'dtags', d: draftId, s: sequences }, opts);

/**
 * Run fn(booking, t) on a locked order the user may access, in one transaction. Service errors with a
 * statusCode become API errors.
 */
const onBooking = (bookingIdOf, fn) => async (req, res, next) => {
  const bookingId = bookingIdOf(req);
  if (!isUuid(bookingId)) return sendError(res, 404, 'Order not found');
  const t = await sequelize.transaction();
  try {
    const booking = await garments.lockBooking(bookingId, (loc) => canAccessLocation(req, loc), t);
    const result = await fn(booking, t, req);
    await t.commit();
    return sendSuccess(res, result.status || 200, result.message, result.data);
  } catch (error) {
    await t.rollback();
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    if (error.name === 'SequelizeUniqueConstraintError') return sendError(res, 409, 'That was just saved by someone else. Refresh and try again.');
    return next(error);
  }
};

/** Same as onBooking but for a garment id (locks the garment's order) */
const onGarment = (fn) => async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Garment not found');
  let garment;
  try {
    garment = await BookingGarment.findByPk(req.params.id, { attributes: ['id', 'bookingId'] });
  } catch (error) {
    return next(error);
  }
  if (!garment) return sendError(res, 404, 'Garment not found');
  return onBooking(() => garment.bookingId, async (booking, t) => {
    const locked = await BookingGarment.findByPk(garment.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!locked) throw garments.garmentError(404, 'Garment not found');
    return fn(locked, booking, t, req);
  })(req, res, next);
};

const serviceMap = async (transaction) => new Map((await Service.findAll({ attributes: ['id', 'name'], transaction })).map(s => [s.id, s.name]));

/** Everything the pricing screen shows for an order */
const garmentBoard = async (booking, t) => {
  const [items, list, services, location, invoice, unexpanded] = await Promise.all([
    BookingItem.findAll({ where: { bookingId: booking.id }, order: [['created_at', 'ASC']], transaction: t }),
    BookingGarment.findAll({ where: { bookingId: booking.id }, order: [['sequence', 'ASC']], transaction: t }),
    Service.findAll({ where: { isActive: true }, order: [['sortOrder', 'ASC'], ['name', 'ASC']], transaction: t }),
    booking.locationId ? Location.findByPk(booking.locationId, { attributes: ['id', 'name', 'code'], transaction: t }) : null,
    invoices.currentInvoice(booking.id, t),
    garments.unexpandedLines(booking, t),
  ]);
  const names = new Map(services.map(s => [s.id, s.name]));
  const itemIds = [...new Set(list.map(g => g.itemId).filter(Boolean))];
  const byKg = new Set((itemIds.length ? await Item.findAll({ where: { id: itemIds, perKg: true }, attributes: ['id'], transaction: t }) : []).map(i => i.id));
  const totals = list.length ? await garments.computeTotals(booking, list, {}, t) : null;
  return {
    booking: {
      id: booking.id, orderNumber: booking.orderNumber, status: booking.status, orderType: booking.orderType, bookingType: booking.bookingType,
      orderSource: booking.orderSource, customerName: booking.customerName, customerPhone: booking.customerPhone,
      subtotal: Number(booking.subtotal), discount: Number(booking.discount), deliveryFee: Number(booking.deliveryFee), total: Number(booking.total),
      pricingStatus: booking.pricingStatus, verificationStatus: booking.verificationStatus, receivedAt: booking.receivedAt,
      invoiceNumber: booking.invoiceNumber, estimatedDeliveryDate: booking.estimatedDeliveryDate, location,
    },
    payment: ledger.paymentSummary(booking),
    items,
    garments: await Promise.all(list.map(async g => ({
      ...g.toJSON(), serviceName: names.get(g.serviceId) || null, perKg: byKg.has(g.itemId),
      // Not weighed yet: the price of 1 kg to start with
      ...(byKg.has(g.itemId) && !g.kg && { perKgPrice: await garments.defaultPrice({ itemId: g.itemId, serviceId: g.serviceId, locationId: booking.locationId }, t) }),
    }))),
    services,
    unexpanded,
    preview: totals && Object.fromEntries(Object.entries({
      subtotal: totals.subtotal, itemDiscounts: totals.itemDiscounts, extras: totals.extras, discount: totals.discount,
      deliveryFee: totals.deliveryFee, gst: totals.gst.tax, roundOff: totals.roundOff, total: totals.total,
    }).map(([k, v]) => [k, fromPaise(v)])),
    invoice: invoice ? { id: invoice.id, invoiceNumber: invoice.invoiceNumber, total: Number(invoice.total), revision: invoice.revision, issuedAt: invoice.issuedAt } : null,
    invoiceBlocker: invoice ? null : invoices.invoiceBlocker(booking),
  };
};

// ----- Garments -----

const getGarments = onBooking(r => r.params.id, async (booking, t) => ({ message: 'Garments fetched', data: await garmentBoard(booking, t) }));

const addGarment = onBooking(r => r.params.id, async (booking, t, req) => {
  const created = await garments.addGarments(booking, req.body || {}, req.user.id, t);
  return { status: 201, message: `${created.length} garment${created.length === 1 ? '' : 's'} added`, data: await garmentBoard(booking, t) };
});

const expandGarments = onBooking(r => r.params.id, async (booking, t, req) => {
  const created = await garments.expandItems(booking, { bookingItemId: isUuid(req.body?.bookingItemId) ? req.body.bookingItemId : null }, req.user.id, t);
  return { status: created.length ? 201 : 200, message: created.length ? `${created.length} garment${created.length === 1 ? '' : 's'} listed individually` : 'Every piece is already listed', data: await garmentBoard(booking, t) };
});

const cloneGarment = onGarment(async (garment, booking, t, req) => {
  const mode = req.body?.mode === 'duplicate' ? 'duplicate' : 'clone';
  const created = await garments.cloneGarment(garment, booking, { mode, count: req.body?.count ?? 1 }, req.user.id, t);
  return { status: 201, message: `${mode === 'clone' ? 'Cloned' : 'Duplicated'} ${garment.tagNumber} → ${created.map(c => c.tagNumber).join(', ')}`, data: await garmentBoard(booking, t) };
});

const updateGarment = onGarment(async (garment, booking, t, req) => {
  await garments.updateGarment(garment, booking, req.body || {}, req.user.id, t);
  return { message: 'Garment updated', data: await garmentBoard(booking, t) };
});

const removeGarment = onGarment(async (garment, booking, t, req) => {
  await garments.removeGarment(garment, booking, req.user.id, req.body?.reason || req.query.reason, t);
  return { message: `Removed ${garment.tagNumber}`, data: await garmentBoard(booking, t) };
});

/** Workshop Staff set the processing stages only: 'delivered' is the counter's handover and can't be undone */
const assertGarmentStatusRole = (req) => {
  if (!canSetGarmentStatus(req.user.role, req.body?.status)) throw garments.garmentError(403, 'Only the counter can mark garments delivered');
};

const setGarmentStatus = onGarment(async (garment, booking, t, req) => {
  assertGarmentStatusRole(req);
  await garments.setGarmentStatus(garment, booking, req.body?.status, req.body?.note, req.user.id, t);
  return { message: `${garment.tagNumber}: ${String(req.body.status).replace(/_/g, ' ')}`, data: { id: garment.id, status: garment.status } };
});

/** PATCH /admin/bookings/:id/garments/status { status, garmentIds? } — move several garments at once */
const setGarmentsStatus = onBooking(r => r.params.id, async (booking, t, req) => {
  assertGarmentStatusRole(req);
  const ids = Array.isArray(req.body?.garmentIds) ? req.body.garmentIds.filter(isUuid) : null;
  const list = await BookingGarment.findAll({ where: { bookingId: booking.id, ...(ids ? { id: ids } : {}) }, lock: t.LOCK.UPDATE, transaction: t });
  for (const g of list) await garments.setGarmentStatus(g, booking, req.body?.status, req.body?.note, req.user.id, t);
  return { message: `${list.length} garment${list.length === 1 ? '' : 's'} updated`, data: await garmentBoard(booking, t) };
});

const finalizePricing = onBooking(r => r.params.id, async (booking, t, req) => {
  const result = await garments.finalizePricing(booking, { orderDiscount: req.body?.orderDiscount }, req.user.id, t);
  // Tell an app customer when the final price differs from what they saw
  if (result.changed && booking.userId) {
    const { createNotification } = require('../services/notification.service');
    const p = result.payment;
    await createNotification(booking.userId, {
      title: `Order #${booking.orderNumber} final price: ₹${booking.total}`,
      body: p.balanceDue > 0 ? `After checking your clothes the total is ₹${booking.total}. ₹${p.balanceDue} is due.`
        : p.creditDue > 0 ? `After checking your clothes the total is ₹${booking.total}. ₹${p.creditDue} will be credited back to you.`
          : `After checking your clothes the total is ₹${booking.total}.`,
      type: 'order',
    }).catch(() => {});
  }
  const inv = result.invoice?.invoice;
  return {
    message: `Pricing finalized: ₹${booking.total}${inv ? ` · invoice ${inv.invoiceNumber}` : ''}${result.invoice?.replaced ? ` (replaces ${result.invoice.replaced})` : ''}`,
    data: await garmentBoard(booking, t),
  };
});

const reopenPricing = onBooking(r => r.params.id, async (booking, t, req) => {
  await garments.reopenPricing(booking, req.body?.reason, req.user.id, t);
  return { message: 'Pricing reopened', data: await garmentBoard(booking, t) };
});

/** GET /admin/garments/by-tag/:tag — scan a tag: garment, its order and its movement history */
const garmentByTag = async (req, res, next) => {
  try {
    const tag = String(req.params.tag || '').trim().toUpperCase();
    const garment = await BookingGarment.findOne({ where: { tagNumber: tag } });
    if (!garment) return sendError(res, 404, 'No garment has this tag');
    const booking = await Booking.findByPk(garment.bookingId, {
      attributes: ['id', 'orderNumber', 'invoiceNumber', 'status', 'locationId', 'customerName', 'estimatedDeliveryDate', 'dueTime', 'pricingStatus'],
      include: [{ model: Location, as: 'location', attributes: ['id', 'name', 'code'] }],
    });
    if (!booking || !canAccessLocation(req, booking.locationId)) return sendError(res, 404, 'No garment has this tag');
    const [events, names] = await Promise.all([
      GarmentEvent.findAll({ where: { garmentId: garment.id }, include: [{ model: User, as: 'actor', attributes: ['id', 'name', 'role'] }], order: [['created_at', 'ASC']] }),
      serviceMap(),
    ]);
    return sendSuccess(res, 200, 'Garment found', { garment: { ...garment.toJSON(), serviceName: names.get(garment.serviceId) || null }, booking, events });
  } catch (error) {
    next(error);
  }
};

/** POST /admin/bookings/:id/tags/print { garmentIds?, reason?, size? } — records the print (or reprint) and returns the print link */
const printTags = onBooking(r => r.params.id, async (booking, t, req) => {
  const ids = Array.isArray(req.body?.garmentIds) && req.body.garmentIds.length ? req.body.garmentIds.filter(isUuid) : null;
  const list = await BookingGarment.findAll({ where: { bookingId: booking.id, ...(ids ? { id: ids } : {}) }, order: [['sequence', 'ASC']], lock: t.LOCK.UPDATE, transaction: t });
  if (!list.length) throw garments.garmentError(422, 'There are no garments to print. List the garments first.');
  const reprints = list.filter(g => g.tagPrintCount > 0).length;
  await garments.recordTagPrint(list, req.user.id, req.body?.reason, t);
  if (!booking.barcodePrinted) {
    booking.barcodePrinted = true;
    await booking.save({ transaction: t });
  }
  return {
    message: `${list.length} tag${list.length === 1 ? '' : 's'}${reprints ? ` (${reprints} reprint${reprints === 1 ? '' : 's'})` : ''} ready to print`,
    data: { url: tagsLink(req, booking.id, ids, { size: req.body?.size, print: true }), count: list.length, reprints },
  };
});

// ----- Invoices -----

/** POST /admin/bookings/:id/invoice — generate (idempotent: returns the issued one if there is one) */
const generateInvoice = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Order not found');
  try {
    const booking = await Booking.findByPk(req.params.id, { attributes: ['id', 'locationId'] });
    if (!booking || !canAccessLocation(req, booking.locationId)) return sendError(res, 404, 'Order not found');
    const { invoice, created } = await invoices.issueInvoice(booking.id, { actorId: req.user.id });
    return sendSuccess(res, created ? 201 : 200, created ? `Invoice ${invoice.invoiceNumber} generated` : `Invoice ${invoice.invoiceNumber} already exists`, {
      created, invoice: await invoices.invoiceView(invoice), url: invoiceLink(req, invoice.id),
    });
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    if (error.name === 'SequelizeUniqueConstraintError') return sendError(res, 409, 'The invoice was just generated. Refresh to see it.');
    next(error);
  }
};

/** GET /admin/bookings/:id/invoice — the current invoice (or the latest cancelled one) with payments */
const getInvoice = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Order not found');
  try {
    const booking = await Booking.findByPk(req.params.id);
    if (!booking || !canAccessLocation(req, booking.locationId)) return sendError(res, 404, 'Order not found');
    const invoice = await Invoice.findOne({ where: { bookingId: booking.id }, order: [['status', 'DESC'], ['revision', 'DESC']] });
    if (!invoice) return sendError(res, 404, invoices.invoiceBlocker(booking) || 'No invoice yet. Generate it.');
    return sendSuccess(res, 200, 'Invoice fetched', { invoice: await invoices.invoiceView(invoice), url: invoiceLink(req, invoice.id) });
  } catch (error) {
    next(error);
  }
};

/** POST /admin/invoices/:id/link { size?, print? } — signed printable link (also used for reprints) */
const invoicePrintLink = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Invoice not found');
  try {
    const invoice = await Invoice.findByPk(req.params.id, { attributes: ['id', 'locationId', 'invoiceNumber'] });
    if (!invoice || !canAccessLocation(req, invoice.locationId)) return sendError(res, 404, 'Invoice not found');
    return sendSuccess(res, 200, 'Print link ready', { url: invoiceLink(req, invoice.id, { size: req.body?.size, print: !!req.body?.print }) });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /admin/invoices/:id/cancel { reason, reissue }
 * Cancel an invoice (kept on record) and, normally, issue a corrected revision with a new number.
 * Cancelling without a replacement is for admins only.
 */
const cancelInvoice = async (req, res, next) => {
  if (!isUuid(req.params.id)) return sendError(res, 404, 'Invoice not found');
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 5) return sendError(res, 422, 'Give a reason (at least 5 characters)');
  const reissue = req.body?.reissue !== false;
  if (!reissue && req.user.role !== 'admin') return sendError(res, 403, 'Only an admin can cancel an invoice without issuing a corrected one');
  try {
    const invoice = await Invoice.findByPk(req.params.id, { attributes: ['id', 'locationId'] });
    if (!invoice || !canAccessLocation(req, invoice.locationId)) return sendError(res, 404, 'Invoice not found');
    const result = await invoices.cancelInvoice(invoice.id, { reason, reissue, actorId: req.user.id });
    return sendSuccess(res, 200, result.invoice ? `Cancelled ${result.cancelled.invoiceNumber}; issued ${result.invoice.invoiceNumber}` : `Cancelled ${result.cancelled.invoiceNumber}`, {
      cancelled: result.cancelled, invoice: result.invoice ? await invoices.invoiceView(result.invoice) : null,
    });
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    next(error);
  }
};

/**
 * GET /admin/invoices ?search= &tab=all|paid|due|refunded|cancelled &dateFrom= &dateTo= &orderType= &page= &limit=
 * The Invoices page: all invoices, newest first (a branch manager's own store; the owner's picked store, or all)
 */
const listInvoices = async (req, res, next) => {
  try {
    const { data, error } = await invoiceList(req);
    if (error) return sendError(res, 422, error);
    return sendSuccess(res, 200, 'Invoices fetched', data);
  } catch (error) {
    next(error);
  }
};

/** GET /admin/invoices/missing — orders without an issued invoice, each with what blocks it (if anything) */
const missingInvoices = async (req, res, next) => {
  try {
    const rows = await invoices.findMissingInvoices(locationFilter(req));
    return sendSuccess(res, 200, 'Orders without an invoice', { orders: rows, ready: rows.filter(r => !r.blocker).length });
  } catch (error) {
    next(error);
  }
};

/** POST /admin/invoices/backfill { bookingIds? } — issue invoices for eligible orders (each in its own transaction) */
const backfillInvoices = async (req, res, next) => {
  try {
    let rows = await invoices.findMissingInvoices(locationFilter(req), 500);
    if (Array.isArray(req.body?.bookingIds)) rows = rows.filter(r => req.body.bookingIds.includes(r.id));
    const results = [];
    for (const row of rows.filter(r => !r.blocker)) {
      try {
        const { invoice, created } = await invoices.issueInvoice(row.id, { actorId: req.user.id });
        results.push({ bookingId: row.id, orderNumber: row.orderNumber, invoiceNumber: invoice.invoiceNumber, created });
      } catch (error) {
        results.push({ bookingId: row.id, orderNumber: row.orderNumber, error: error.message });
      }
    }
    const issued = results.filter(r => r.created).length;
    return sendSuccess(res, 200, `${issued} invoice${issued === 1 ? '' : 's'} generated`, { results, skipped: rows.filter(r => r.blocker).map(r => ({ orderNumber: r.orderNumber, blocker: r.blocker })) });
  } catch (error) {
    next(error);
  }
};

// ----- Payments -----

const getPayments = onBooking(r => r.params.id, async (booking, t) => ({
  message: 'Payments fetched',
  data: { summary: ledger.paymentSummary(booking), payments: await ledger.paymentHistory(booking.id, t) },
}));

/**
 * POST /admin/bookings/:id/payments { amount, method, reference?, note?, requestId? }
 * Record a payment taken at the counter (cash, UPI, card, bank). It can't be more than the balance due.
 * requestId makes a retried submit return the first one instead of recording it twice.
 */
const collectPayment = onBooking(r => r.params.id, async (booking, t, req) => {
  const { amount, method, reference, note, requestId } = req.body || {};
  if (booking.status === 'cancelled') throw garments.garmentError(409, 'The order is cancelled');
  if (!isAmount(amount, 1000000) || !(toPaise(amount) > 0)) throw garments.garmentError(422, 'Enter the amount received');
  if (!['cash', 'upi', 'card', 'bank'].includes(method)) throw garments.garmentError(422, 'Method must be cash, upi, card or bank');
  if (['upi', 'card', 'bank'].includes(method) && !(typeof reference === 'string' && reference.trim().length >= 4)) throw garments.garmentError(422, 'Enter the transaction reference');
  const summary = ledger.paymentSummary(booking);
  if (toPaise(amount) > toPaise(summary.balanceDue)) throw garments.garmentError(422, summary.balanceDue > 0 ? `Only ₹${summary.balanceDue} is due` : 'Nothing is due on this order');
  const result = await ledger.recordPayment(booking, {
    amount, method, source: 'counter', reference: reference?.trim() || null, note, collectedBy: req.user.id,
    gatewayPaymentId: typeof requestId === 'string' && requestId.length >= 8 ? `req_${requestId.slice(0, 50)}` : null,
  }, t);
  if (!result.duplicate) {
    const BookingEvent = require('../models/booking-event.model');
    await BookingEvent.create({ bookingId: booking.id, actorId: req.user.id, type: 'payment', amount: fromPaise(toPaise(amount)), note: `${method.toUpperCase()}${reference ? ` ${reference}` : ''}` }, { transaction: t });
  }
  return { status: result.duplicate ? 200 : 201, message: result.duplicate ? 'Already recorded' : `₹${fromPaise(toPaise(amount))} received`, data: { summary: result.summary, payment: result.payment } };
});

/** POST /admin/bookings/:id/refund-credit { amount?, note } (admins) — refund an overpayment to the customer's wallet */
const refundCredit = onBooking(r => r.params.id, async (booking, t, req) => {
  const summary = ledger.paymentSummary(booking);
  if (!(summary.creditDue > 0)) throw garments.garmentError(409, 'Nothing is owed to the customer on this order');
  if (!booking.userId) throw garments.garmentError(409, 'This customer has no app account; refund at the counter and record it');
  if ((await User.findByPk(booking.userId, { attributes: ['deletedAt'], transaction: t }))?.deletedAt) throw garments.garmentError(409, 'This customer deleted their account; refund at the counter and record it');
  const amount = req.body?.amount !== undefined ? Number(req.body.amount) : summary.creditDue;
  if (!isAmount(amount) || toPaise(amount) <= 0 || toPaise(amount) > toPaise(summary.creditDue)) throw garments.garmentError(422, `Refund up to ₹${summary.creditDue}`);
  await refundToWallet(booking.userId, fromPaise(toPaise(amount)), booking.id, t, `Refund of overpayment for order #${booking.orderNumber}`);
  const result = await ledger.recordPayment(booking, { amount, method: 'wallet', source: 'counter', kind: 'refund', collectedBy: req.user.id, note: req.body?.note }, t);
  return { message: `₹${fromPaise(toPaise(amount))} refunded to the customer's wallet`, data: { summary: result.summary } };
});

module.exports = {
  invoiceLink, tagsLink, draftTagsLink, baseUrl,
  getGarments, addGarment, expandGarments, cloneGarment, updateGarment, removeGarment, setGarmentStatus, setGarmentsStatus,
  finalizePricing, reopenPricing, garmentByTag, printTags,
  generateInvoice, getInvoice, invoicePrintLink, cancelInvoice, listInvoices, missingInvoices, backfillInvoices,
  getPayments, collectPayment, refundCredit,
  garmentBoard, onBooking,
};
