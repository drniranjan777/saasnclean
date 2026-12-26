const { TIME_ZONE } = require('../config/store-time');
const { Booking, BookingItem } = require('../models/booking.model');
const User = require('../models/user.model');
const { Location } = require('../models/location.model');
const { nextInvoiceNumber } = require('../services/location.service');
const { startOfIndiaDay } = require('../utils/booking-filters');
const { isUuid, scopedLocationId, locationFilter, canAccessLocation } = require('../utils/location-scope');
const { sendSuccess, sendError } = require('../utils/response');
const { sequelize } = require('../config/db');
const { generateOrderNumber, paging } = require('../utils/helpers');
const { Op } = require('sequelize');
const crypto = require('crypto');
const GstSettings = require('../models/gst-settings.model');
const { IN_INDIA } = require('../config/store-country');
const { normalisePhone } = require('../utils/phone');
const drafts = require('../services/pos-draft.service');
const { BookingGarment, Invoice } = require('../models/billing.model');
const { createGarments, assertPriceSet, assertWeighed, resolveService } = require('../services/garment.service');
const { recordPayment, methodFor, paymentSummary } = require('../services/payment-ledger.service');
const { issueInvoice } = require('../services/invoice.service');
const { getEffectiveSettings } = require('../services/invoice-settings.service');
const { toPaise, fromPaise, isAmount } = require('../utils/money');

/** Today in India, YYYY-MM-DD */
const indiaToday = () => new Date().toLocaleDateString('en-CA', { timeZone: TIME_ZONE });

/**
 * Generate unique barcode for an item
 * Format: ORD-XXX-ITEM-01
 */
const generateBarcode = (orderNumber, itemIndex) => {
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${orderNumber}-${(itemIndex + 1).toString().padStart(2, '0')}-${suffix}`;
};

/** Full POS order response (also returned again for a repeated submit with the same idempotency key) */
const posResponse = async (req, bookingId, location) => {
  const fullBooking = await Booking.findByPk(bookingId, { include: [{ model: BookingItem, as: 'items' }] });
  const garments = await BookingGarment.findAll({ where: { bookingId }, order: [['sequence', 'ASC']], attributes: ['id', 'sequence', 'tagNumber', 'name', 'price', 'kg', 'kgRate', 'pieces', 'lineTotal', 'color', 'remarks', 'bookingItemId'] });
  const invoice = await Invoice.findOne({ where: { bookingId, status: 'issued' }, attributes: ['id', 'invoiceNumber'] });
  const { invoiceLink, tagsLink } = require('./billing.controller');
  return {
    booking: fullBooking,
    invoiceNumber: fullBooking.invoiceNumber,
    invoiceId: invoice?.id || null,
    // Store details for the printed receipt
    location: {
      id: location.id, name: location.name, code: location.code, addressLine: location.addressLine,
      city: location.city, state: location.state, pincode: location.pincode, phone: location.phone, gstin: location.gstin,
    },
    barcodes: fullBooking.items.map(i => ({ name: i.name, barcode: i.barcode, garmentColor: i.garmentColor })),
    garments,
    payment: paymentSummary(fullBooking),
    links: {
      invoice: invoice ? invoiceLink(req, invoice.id, { print: true }) : null,
      tags: garments.length ? tagsLink(req, bookingId, null, { print: true }) : null,
    },
  };
};

/**
 * POST /api/v1/admin/pos/create-order
 * Create an offline (walk-in) order. Each item line is either
 * - standard pricing: { itemId, name, quantity, price, … }  (quantity × price), or
 * - individual pricing: { itemId, name, pricingMode: 'individual', garments: [{ price, discount?, color?, brand?, remarks? }] }.
 * Or, instead of items, garments: [{ itemId?, name, serviceId?, price, discount?, color?, size?, remarks?, sequence?, kg?, kgRate?, pieces? }]
 * (with kg, the price is worked out from the price of 1 kg, kgRate; pieces: how many clothes are in it),
 * one entry per piece (1 to 200): alike pieces become one line, the garments keep the given order and sequences.
 * Every physical garment gets its own record and tag either way. Totals are worked out here in paise.
 * expectedDeliveryDate (YYYY-MM-DD) and dueTime (HH:MM, needs the date): when the order is due.
 * draftId: the counter bill this was (pos-draft.service): the order gets its reserved number, and tags printed before
 * payment are recorded on the garments. 409 with errors: [{ code }] when it can't be used: DRAFT_DONE (already saved,
 * with orderId and orderNumber), DRAFT_TAKEN (another screen took the bill over since draftHolder was given) or
 * DRAFT_GONE (deleted, or of another store).
 * idempotencyKey: a repeated submit (double click, retry) returns the first order instead of a second bill.
 * earlierKeys: keys of submits of this bill that got no answer before it was changed; if one of them was saved, the
 * answer is DRAFT_DONE with that order, instead of billing the same clothes twice.
 * amountReceived: optional part payment (advance) when less than the total.
 */
const createOfflineOrder = async (req, res, next) => {
  const {
    customerName, customerPhone, customerNote,
    items, // see above
    discount = 0,
    paymentMethod, // cod (cash), upi, card, wallet (pay later)
    paymentMethodDetail, // "Cash", "UPI - PhonePe", "Card - HDFC"
    paymentStatus = 'paid', // paid, pending (for pay_later)
    expectedDeliveryDate,
    amountReceived,
    draftId,
    draftHolder,
  } = req.body;
  const isKey = (key) => typeof key === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(key);
  const idempotencyKey = isKey(req.body.idempotencyKey) ? req.body.idempotencyKey : null;
  const earlierKeys = Array.isArray(req.body.earlierKeys) ? req.body.earlierKeys.filter(isKey).slice(0, 20) : [];

  // Validate
  if (!customerName || !customerPhone) return sendError(res, 422, 'Customer name and phone are required');
  const piecewise = Array.isArray(req.body.garments);
  if (!piecewise && (!items || !Array.isArray(items) || items.length === 0)) return sendError(res, 422, 'At least one item is required');
  if (!isAmount(discount, 1000000)) return sendError(res, 422, 'Discount must be an amount');
  if (amountReceived !== undefined && amountReceived !== null && amountReceived !== '' && !isAmount(amountReceived, 1000000)) return sendError(res, 422, 'Amount received must be an amount');
  let due;
  let pieceList = [];
  try {
    due = drafts.dueInput(expectedDeliveryDate, req.body.dueTime);
    if (piecewise) pieceList = drafts.orderGarments(req.body.garments);
  } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    return next(error);
  }
  const lines = [];
  for (const item of piecewise ? [] : items) {
    const individual = item.pricingMode === 'individual' && Array.isArray(item.garments);
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 120) : '';
    if (!name) return sendError(res, 422, 'Each item needs a name');
    if (individual) {
      if (!item.garments.length || item.garments.length > 200) return sendError(res, 422, `${name}: add 1 to 200 garments`);
      for (const g of item.garments) {
        if (!isAmount(g.price, 100000)) return sendError(res, 422, `${name}: each garment needs a price from 0 to 100000`);
        if (g.discount !== undefined && g.discount !== '' && (!isAmount(g.discount, 100000) || toPaise(g.discount) > toPaise(g.price))) return sendError(res, 422, `${name}: a garment discount can't be more than its price`);
      }
    } else {
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > 500) return sendError(res, 422, `${name}: quantity must be from 1 to 500`);
      if (!isAmount(item.price, 100000)) return sendError(res, 422, `${name}: price must be from 0 to 100000`);
    }
    lines.push({ ...item, name, individual });
  }

  // The bill belongs to a store: the manager's own, or the one the admin is billing for
  const locationId = scopedLocationId(req) || (isUuid(req.body.locationId) ? req.body.locationId : null);

  const t = await sequelize.transaction();
  try {
    const location = locationId ? await Location.findOne({ where: { id: locationId, isActive: true }, transaction: t }) : null;
    if (!location) {
      await t.rollback();
      return sendError(res, 422, 'Choose an active store location for this bill');
    }

    // Same submit again: return the order it created
    if (idempotencyKey) {
      const existing = await Booking.findOne({ where: { idempotencyKey, locationId: location.id, orderType: 'offline' }, transaction: t });
      if (existing) {
        if (draftId) await drafts.dropSpare({ id: draftId, locationId: location.id, holder: draftHolder }, t);
        await t.commit();
        return sendSuccess(res, 200, 'Order already created', await posResponse(req, existing.id, location));
      }
    }
    const before = earlierKeys.length
      ? await Booking.findOne({ where: { idempotencyKey: earlierKeys, locationId: location.id, orderType: 'offline' }, attributes: ['id', 'orderNumber'], transaction: t })
      : null;
    if (before) {
      // The number reserved since then would stay in the list of waiting bills, to be billed a second time
      if (draftId) await drafts.dropSpare({ id: draftId, locationId: location.id, holder: draftHolder }, t);
      await t.commit();
      throw drafts.doneError({ bookingId: before.id, orderNumber: before.orderNumber });
    }
    // A bill held for days: its date has to be chosen again (the same rule as changing an order's dates)
    if (piecewise && due.date && due.date < indiaToday()) throw drafts.draftError(422, 'The due date can\'t be before the day the order is placed');

    // The bill's reserved number (its tags may be printed already); the lock lets only one counter save it
    const draft = draftId ? await drafts.lockDraftForOrder({ id: draftId, locationId: location.id, holder: draftHolder }, t) : null;
    if (draft?.status === 'done') {
      // Saved while this request waited for the lock: the same submit gets that order, another one is told
      const saved = idempotencyKey ? await Booking.findOne({ where: { id: draft.bookingId, idempotencyKey }, attributes: ['id'], transaction: t }) : null;
      if (!saved) throw drafts.doneError(draft);
      await t.rollback();
      return sendSuccess(res, 200, 'Order already created', await posResponse(req, saved.id, location));
    }

    const orderNumber = draft ? draft.orderNumber : await generateOrderNumber(t);
    const defaultService = await resolveService(null, t);

    // Lines and their garments (individual pricing: one line per distinct price so qty × price still holds)
    const orderItems = piecewise ? await drafts.orderLines(pieceList, { locationId: location.id, defaultService }, t) : [];
    for (const item of lines) {
      const base = {
        itemId: item.itemId || null, name: item.name, color: item.color || null, size: item.size || null,
        garmentColor: item.garmentColor || null, itemNote: item.itemNote || null, serviceId: isUuid(item.serviceId) ? item.serviceId : defaultService,
      };
      if (item.individual) {
        const groups = new Map();
        for (const g of item.garments) {
          const key = `${toPaise(g.price)}|${toPaise(g.discount || 0)}`;
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(g);
        }
        for (const group of groups.values()) {
          const unit = toPaise(group[0].price) - toPaise(group[0].discount || 0);
          orderItems.push({ ...base, quantity: group.length, price: fromPaise(unit), lineTotal: fromPaise(unit * group.length), garments: group });
        }
      } else {
        const qty = Number(item.quantity);
        orderItems.push({
          ...base, quantity: qty, price: fromPaise(toPaise(item.price)), lineTotal: fromPaise(toPaise(item.price) * qty),
          garments: Array.from({ length: qty }, () => ({ price: item.price, color: item.garmentColor || item.color, remarks: item.itemNote })),
        });
      }
    }

    if (!piecewise) {
      await assertPriceSet(orderItems, t);
      await assertWeighed(orderItems, t); // weights are only sent with `garments`
    }

    // Totals in paise: subtotal, discount, GST (the store's GST setting), round-off when configured
    const subtotalP = orderItems.reduce((s, i) => s + toPaise(i.lineTotal), 0);
    const gst = await GstSettings.findOne({ transaction: t });
    const settings = await getEffectiveSettings(location.id, t);
    const { discount: discountP, rate, tax, total: totalP } = drafts.billTotals({ subtotalP, discountP: toPaise(discount) }, gst, settings.roundOff);
    // The store's next invoice number. A bill of 0 is never invoiced: taking one would leave a gap in the invoice series.
    const invoiceNumber = totalP > 0 ? await nextInvoiceNumber(location.id, t) : null;

    // Check if customer exists (link to app user if phone matches)
    const existingUser = await User.findOne({ where: { phone: IN_INDIA ? String(customerPhone).slice(-10) : normalisePhone(customerPhone) }, transaction: t });

    // Create booking
    const booking = await Booking.create({
      userId: existingUser?.id || null,
      orderNumber,
      invoiceNumber,
      locationId: location.id,
      orderType: 'offline',
      orderSource: 'pos',
      idempotencyKey,
      addressId: null,
      pickupDate: null,
      timeSlotId: null,
      subtotal: fromPaise(subtotalP),
      deliveryFee: 0,
      discount: fromPaise(discountP),
      gstAmount: fromPaise(tax.tax),
      gstRate: rate,
      cgst: fromPaise(tax.cgst),
      sgst: fromPaise(tax.sgst),
      total: fromPaise(totalP),
      paymentMethod: paymentMethod || 'cod',
      paymentMethodDetail: paymentMethodDetail || 'Cash',
      paymentStatus: 'pending',
      status: 'in_process', // the clothes are already at the store: no accepting, no pickup
      customerName,
      customerPhone: IN_INDIA ? customerPhone : normalisePhone(customerPhone),
      customerNote: customerNote || null,
      disclaimerAccepted: true,
      estimatedDeliveryDate: due.date,
      dueTime: due.time,
      barcodePrinted: false,
      pricingStatus: 'finalized',
      pricingFinalizedAt: new Date(),
    }, { transaction: t });

    // Create booking items with barcodes, then one garment (with its own tag) per piece
    const specs = [];
    for (const [idx, item] of orderItems.entries()) {
      const { garments: pieces, ...line } = item;
      const row = await BookingItem.create({ bookingId: booking.id, ...line, barcode: generateBarcode(orderNumber, idx) }, { transaction: t });
      for (const g of pieces) {
        specs.push({
          bookingItemId: row.id, itemId: line.itemId, serviceId: line.serviceId, name: line.name,
          price: g.price, discount: g.discount || 0, kg: g.kg, kgRate: g.kgRate, pieces: g.pieces,
          color: g.color || null, brand: g.brand || null, size: g.size || line.size || null, remarks: g.remarks || null,
          ...(piecewise ? { sequence: g.sequence, tagNumber: draft?.tagNumbers[g.sequence], defaultPrice: g.defaultPrice, at: g.at } : {}),
        });
      }
    }
    if (piecewise) specs.sort((a, b) => a.at - b.at); // in the order of the bill, not line by line
    const created = await createGarments(booking, specs, req.user.id, t);
    if (draft) await drafts.finishDraft(draft, booking, created, req.user.id, t);

    // Payment: paid in full, an advance (amountReceived), or nothing yet (pay later)
    const methodLedger = methodFor(paymentMethod === 'wallet' ? 'cash' : paymentMethod);
    const receivedP = amountReceived !== undefined && amountReceived !== null && amountReceived !== '' ? Math.min(toPaise(amountReceived), totalP)
      : (paymentStatus === 'paid' ? totalP : 0);
    if (receivedP > 0) {
      await recordPayment(booking, { amount: fromPaise(receivedP), method: methodLedger, source: 'pos', reference: paymentMethodDetail || null, collectedBy: req.user.id }, t);
    } else if (totalP === 0 && paymentStatus === 'paid') {
      booking.paymentStatus = 'paid';
      await booking.save({ transaction: t });
    }

    await t.commit();

    // Invoice record (keeps the number given above) with seller, customer and tax snapshot
    await issueInvoice(booking.id, { actorId: req.user.id }).catch(() => null);
    return sendSuccess(res, 201, 'Offline order created', await posResponse(req, booking.id, location));
  } catch (error) {
    // After the commit (reading the answer failed) there is nothing left to roll back
    if (!t.finished) await t.rollback();
    if (error.name === 'SequelizeUniqueConstraintError' && idempotencyKey) {
      // A concurrent identical submit won the race: return that order
      const existing = await Booking.findOne({ where: { idempotencyKey, orderType: 'offline' } });
      const location = existing && await Location.findByPk(existing.locationId);
      if (existing && location) return sendSuccess(res, 200, 'Order already created', await posResponse(req, existing.id, location));
    }
    if (error.statusCode) return sendError(res, error.statusCode, error.message, error.errors || null);
    next(error);
  }
};

/**
 * GET /api/v1/admin/pos/orders
 * Get offline orders list
 */
const getOfflineOrders = async (req, res, next) => {
  try {
    const { status, search } = req.query;
    const { page, limit, offset } = paging(req.query);

    const where = { orderType: 'offline', ...locationFilter(req) };
    if (status) where.status = status;
    if (search) {
      where[Op.or] = [
        { orderNumber: { [Op.iLike]: `%${search}%` } },
        { invoiceNumber: { [Op.iLike]: `%${search}%` } },
        { customerName: { [Op.iLike]: `%${search}%` } },
        { customerPhone: { [Op.like]: `%${search}%` } },
      ];
    }

    const { rows, count } = await Booking.findAndCountAll({
      where,
      include: [{ model: BookingItem, as: 'items' }],
      order: [['created_at', 'DESC']],
      limit,
      offset,
    });

    return sendSuccess(res, 200, 'Offline orders fetched', {
      orders: rows,
      total: count,
      page,
      totalPages: Math.ceil(count / limit),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/pos/orders/:id
 * Get single offline order with full details (for invoice/print)
 */
const getOfflineOrderDetail = async (req, res, next) => {
  try {
    const booking = await Booking.findByPk(req.params.id, {
      include: [{ model: BookingItem, as: 'items' }],
    });

    if (!booking || !canAccessLocation(req, booking.locationId)) return sendError(res, 404, 'Order not found');

    return sendSuccess(res, 200, 'Order detail fetched', booking);
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/admin/pos/orders/:id/barcode-printed
 * Mark barcodes as printed
 */
const markBarcodePrinted = async (req, res, next) => {
  try {
    const booking = await Booking.findByPk(req.params.id);
    if (!booking || !canAccessLocation(req, booking.locationId)) return sendError(res, 404, 'Order not found');

    booking.barcodePrinted = true;
    await booking.save();

    return sendSuccess(res, 200, 'Barcode marked as printed');
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/admin/pos/scan-barcode
 * Scan barcode to find item and mark as delivered
 */
const scanBarcode = async (req, res, next) => {
  try {
    const { barcode } = req.body;
    if (!barcode) return sendError(res, 422, 'Barcode is required');

    const bookingItem = await BookingItem.findOne({ where: { barcode } });
    if (!bookingItem) return sendError(res, 404, 'Item not found for this barcode');

    const booking = await Booking.findByPk(bookingItem.bookingId, {
      include: [{ model: BookingItem, as: 'items' }],
    });
    if (!canAccessLocation(req, booking.locationId)) return sendError(res, 404, 'Item not found for this barcode');

    return sendSuccess(res, 200, 'Item found', {
      booking: {
        id: booking.id,
        orderNumber: booking.orderNumber,
        invoiceNumber: booking.invoiceNumber,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        status: booking.status,
        total: booking.total,
      },
      scannedItem: {
        id: bookingItem.id,
        name: bookingItem.name,
        barcode: bookingItem.barcode,
        garmentColor: bookingItem.garmentColor,
        itemNote: bookingItem.itemNote,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/admin/pos/stats
 * Get offline order stats for dashboard
 */
const getOfflineStats = async (req, res, next) => {
  try {
    const offline = { orderType: 'offline', ...locationFilter(req) };

    const totalOfflineOrders = await Booking.count({ where: offline });
    // Today in India time, the same day the Orders page's date filter uses
    const todayOfflineOrders = await Booking.count({
      where: { ...offline, created_at: { [Op.gte]: startOfIndiaDay() } },
    });

    const offlineRevenue = await Booking.sum('total', {
      where: { ...offline, paymentStatus: 'paid' },
    });

    const pendingPayments = await Booking.count({
      where: { ...offline, paymentStatus: 'pending' },
    });

    // Payment method breakdown
    const cashOrders = await Booking.count({ where: { ...offline, paymentMethod: 'cod' } });
    const upiOrders = await Booking.count({ where: { ...offline, paymentMethod: 'upi' } });
    const cardOrders = await Booking.count({ where: { ...offline, paymentMethod: 'card' } });

    return sendSuccess(res, 200, 'Offline stats fetched', {
      totalOfflineOrders,
      todayOfflineOrders,
      offlineRevenue: parseFloat(offlineRevenue || 0),
      pendingPayments,
      paymentBreakdown: { cash: cashOrders, upi: upiOrders, card: cardOrders },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { createOfflineOrder, getOfflineOrders, getOfflineOrderDetail, markBarcodePrinted, scanBarcode, getOfflineStats };
