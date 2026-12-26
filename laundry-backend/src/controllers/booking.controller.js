const { TimeSlot, Booking, BookingItem } = require('../models/booking.model');
const { CartItem } = require('../models/cart.model');
const { Item } = require('../models/category.model');
const Address = require('../models/address.model');
const User = require('../models/user.model');
const { sendSuccess, sendError } = require('../utils/response');
const { sequelize } = require('../config/db');
const { generateOrderNumber, canChangeStatus } = require('../utils/helpers');
const { Op } = require('sequelize');
const { calculatePromoDiscount, markPromoUsed } = require('./promocode.controller');
const { countPromoOnPayment } = require('./webhook.controller');
const { debitWallet, refundToWallet } = require('./wallet.controller');
const { findLocationByPincode, getPriceOverrides, priceAt } = require('../services/location.service');
const { isUuid, canAccessLocation } = require('../utils/location-scope');
const { Location } = require('../models/location.model');
const paymentService = require('../services/payment.service');
const checkout = require('../services/gateway-checkout.service');
const { baseUrl } = require('../utils/base-url');
const { failureSummaries, recordStaffEvent, customerTimeline } = require('./booking-event.controller');
const { memberBenefits, memberDiscountOn } = require('../services/subscription.service');
const { staffOrderFilters, searchTerm, likeText } = require('../utils/booking-filters');
const { listDates, listSlots, assertBookable } = require('../services/pickup-availability.service');
const { ruleFor, chargesFor } = require('../services/delivery-charge.service');
const { ORDER_STATUS, ORDER_STATUS_BACKWARD } = require('../utils/constants');
const { isStoreRole, canMoveStatus, FRONT } = require('../utils/roles');
const { orderCardExtras, namedItems } = require('../services/order-card.service');
const ledger = require('../services/payment-ledger.service');
const { issueInvoice, invoiceBlocker, invoiceView } = require('../services/invoice.service');
const { Invoice } = require('../models/billing.model');
const { invoiceKey } = require('../services/print.service');
const { toPaise } = require('../utils/money');
const logger = require('../utils/logger');

/**
 * Where customers' invoice links go: …/invoice. A server that has a whole domain usually shares it with the panel, and its
 * nginx sends only /api to it: there it stays …/api/v1/invoice until SHORT_INVOICE_LINKS=1 says that /invoice/ is sent too.
 */
const invoiceAddress = (req) => {
  const base = baseUrl(req);
  const whole = process.env.NODE_ENV === 'production' && new URL(base).pathname === '/' && process.env.SHORT_INVOICE_LINKS !== '1';
  return `${base}${whole ? '/api/v1' : ''}/invoice`;
};

/** The invoice link to send to the customer, for the orders that have an invoice; only for the front desk */
const invoiceLinks = async (req, bookings) => {
  if (!FRONT.includes(req.user.role) || !bookings.length) return new Map();
  const invoices = await Invoice.findAll({ where: { bookingId: bookings.map(b => b.id), status: 'issued' }, attributes: ['bookingId'], raw: true });
  const has = new Set(invoices.map(i => i.bookingId));
  return new Map(bookings.filter(b => has.has(b.id)).map(b => [b.id, `${invoiceAddress(req)}/${encodeURIComponent(b.orderNumber)}-${invoiceKey(b.id)}`]));
};

/** Issue an order's invoice after its transaction commits; a failure is logged, never fails the order */
const autoInvoice = async (booking) => {
  if (invoiceBlocker(booking)) return null;
  try {
    return (await issueInvoice(booking.id)).invoice;
  } catch (error) {
    logger.warn(`Invoice for order ${booking.orderNumber} not issued: ${error.message}`);
    return null;
  }
};

/**
 * GET /api/v1/bookings/available-dates[?addressId=|?pincode=]
 * Bookable pickup dates for the customer's store: the admin's booking window (tomorrow onward by default),
 * working days and holidays (see pickup-availability.service). Each: { date, day, display }.
 */
const getAvailableDates = async (req, res, next) => {
  try {
    const location = await resolveSlotLocation(req);
    const { dates } = await listDates(location);
    return sendSuccess(res, 200, 'Available dates fetched', dates
      .filter(d => d.available)
      .map(d => ({ date: d.date, day: d.day, display: d.display })));
  } catch (error) {
    next(error);
  }
};

/**
 * Store whose pickup slots a customer is shown: the one serving ?addressId, else ?pincode,
 * else the customer's default address (as the cart does). null when none applies.
 */
const resolveSlotLocation = async (req) => {
  if (!req.query.addressId && req.query.pincode) return findLocationByPincode(req.query.pincode);
  const address = await Address.findOne({
    where: req.query.addressId ? { id: req.query.addressId, userId: req.user.id } : { userId: req.user.id, isDefault: true },
  });
  return address ? findLocationByPincode(address.pincode) : null;
};

/**
 * GET /api/v1/bookings/time-slots?date=2025-04-10[&addressId=...|&pincode=...]
 * Time slots offered on a date at the customer's store (the slot's weekdays and stores, store capacity and the
 * date's capacity overrides), with availability. Without a store, orders with no store are counted.
 */
const getTimeSlots = async (req, res, next) => {
  try {
    const { date } = req.query;
    if (!date) return sendError(res, 400, 'Date is required');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return sendError(res, 400, 'Date must be YYYY-MM-DD');

    const location = await resolveSlotLocation(req);
    const slots = await listSlots(date, location);
    return sendSuccess(res, 200, 'Time slots fetched', slots.map(({ slot, ...s }) => ({
      ...slot.toJSON(),
      maxBookings: s.capacity,
      bookedCount: s.booked,
      available: s.available,
      remainingSlots: s.remaining,
      status: s.status,
      reason: s.reason,
    })));
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/bookings/confirm
 * Create booking from cart items
 */
const confirmBooking = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    // Any client-sent `discount` is ignored: it is worked out from the promo code below.
    const { addressId, pickupDate, timeSlotId, promoCode, promoCodeId, paymentMethod = 'wallet', notes, disclaimerAccepted } = req.body;

    // Validate address
    const address = await Address.findOne({ where: { id: addressId, userId: req.user.id }, transaction: t });
    if (!address) {
      await t.rollback();
      return sendError(res, 404, 'Address not found');
    }
    // Who placed it, saved on the order so store staff see the customer's name and mobile (like store orders)
    const customer = await User.findByPk(req.user.id, { attributes: ['name', 'phone'], transaction: t });

    // The store serving the pickup pincode handles the order, with its own prices and slot capacity
    const location = await findLocationByPincode(address.pincode, t);

    // The date and slot must be bookable at this store (admin's window, working days, holidays, slot rules), and
    // the slot must still have room: concurrent bookings for the same slot, date and store queue on its lock.
    let timeSlot;
    try {
      ({ timeSlot } = await assertBookable({ pickupDate, timeSlotId, location }, t));
    } catch (error) {
      if (!error.statusCode) throw error;
      await t.rollback();
      return sendError(res, error.statusCode, error.message);
    }

    // Get cart items, locked so a double submit can't turn the same cart into two orders
    const cartItems = await CartItem.findAll({
      where: { userId: req.user.id },
      include: [{ model: Item, as: 'item' }],
      lock: { level: t.LOCK.UPDATE, of: CartItem },
      transaction: t,
    });

    if (cartItems.length === 0) {
      await t.rollback();
      return sendError(res, 400, 'Cart is empty');
    }

    // The store's own prices; items it doesn't offer block the order
    const overrides = await getPriceOverrides(location?.id, cartItems.map(ci => ci.itemId), t);
    const unavailable = cartItems.filter(ci => priceAt(ci.item, overrides.get(ci.itemId)) === null);
    if (unavailable.length) {
      await t.rollback();
      return sendError(res, 400, `Not available at ${location.name}: ${unavailable.map(ci => ci.item.name).join(', ')}. Please remove from your cart.`);
    }

    // Calculate totals
    let subtotal = 0;
    let totalQuantity = 0;
    const bookingItems = cartItems.map(ci => {
      const price = priceAt(ci.item, overrides.get(ci.itemId));
      const lineTotal = price * ci.quantity;
      subtotal += lineTotal;
      totalQuantity += ci.quantity;
      return {
        itemId: ci.itemId,
        name: ci.item.name,
        color: ci.color,
        size: ci.size,
        quantity: ci.quantity,
        price,
        lineTotal,
      };
    });

    // Pickup & delivery charge from the store's charge rule, waived for customers whose plan has free delivery
    const membership = await memberBenefits(req.user.id, t);
    const { deliveryFee } = chargesFor(await ruleFor(location?.id, t), { subtotal, quantity: totalQuantity, freeDelivery: !!membership?.freeDelivery });

    // Validate the promo code and calculate the discount on the server
    let discount = 0;
    let appliedPromoId = null;
    if (promoCode || promoCodeId) {
      const result = await calculatePromoDiscount({
        userId: req.user.id,
        code: promoCode,
        promoCodeId,
        orderAmount: subtotal,
        transaction: t,
      });
      discount = result.discount;
      appliedPromoId = result.promo.id;
    }
    const promoDiscount = discount;

    // The plan's member discount is added to any promo discount (never more than the subtotal).
    // Both are kept in the booking's one `discount` column, so totals add up everywhere it's shown.
    const memberDiscount = memberDiscountOn(subtotal, membership);
    discount = Math.min(subtotal, Math.round((promoDiscount + memberDiscount) * 100) / 100);

    const total = Math.round((subtotal - discount + deliveryFee) * 100) / 100;

    // Card/UPI orders stay pending until the Razorpay payment is verified
    const needsOnlinePayment = ['card', 'upi'].includes(paymentMethod) && total > 0;
    let paymentStatus = 'paid';
    if (paymentMethod === 'cod' || needsOnlinePayment) paymentStatus = 'pending';

    // Estimated delivery (pickup date + 2 days)
    const estDelivery = new Date(pickupDate);
    estDelivery.setDate(estDelivery.getDate() + 2);

    // Create booking
    const booking = await Booking.create({
      userId: req.user.id,
      orderNumber: await generateOrderNumber(t),
      locationId: location?.id || null,
      addressId,
      pickupDate,
      timeSlotId,
      subtotal,
      deliveryFee,
      discount,
      total,
      promoCodeId: appliedPromoId,
      paymentMethod,
      paymentStatus,
      status: needsOnlinePayment ? 'pending' : 'confirmed',
      customerName: customer?.name || address.fullName,
      customerPhone: customer?.phone || address.phone,
      orderSource: 'app',
      notes,
      disclaimerAccepted: disclaimerAccepted || false,
      estimatedDeliveryDate: estDelivery.toISOString().split('T')[0],
    }, { transaction: t });

    // Create booking items
    for (const item of bookingItems) {
      await BookingItem.create({
        bookingId: booking.id,
        ...item,
      }, { transaction: t });
    }

    // Clear the cart items that were ordered (not ones added since they were read)
    await CartItem.destroy({ where: { id: cartItems.map(ci => ci.id) }, transaction: t });

    // If wallet payment, debit wallet
    if (paymentMethod === 'wallet') {
      await debitWallet(req.user.id, total, booking.id, t, { description: `Payment for order #${booking.orderNumber}` });
      if (total > 0) await ledger.recordPayment(booking, { amount: total, method: 'wallet', source: 'wallet', reference: `Wallet · order ${booking.orderNumber}` }, t);
    }

    // Promo usage is counted now for wallet/COD orders, or once an online payment is verified
    if (appliedPromoId && !needsOnlinePayment) {
      await markPromoUsed(req.user.id, appliedPromoId, t);
    }

    // Start the payment (a Razorpay order, or the gateway's page) before committing so a gateway failure rolls the booking back
    let payment = null;
    if (needsOnlinePayment) {
      payment = await checkout.startPayment({
        amount: total,
        receipt: booking.orderNumber,
        description: `Order ${booking.orderNumber}`,
        baseUrl: baseUrl(req),
        transaction: t,
        notes: { purpose: 'booking', bookingId: booking.id, userId: req.user.id },
      });
    }

    await t.commit();

    // Prices are final for an app order, so its invoice is issued now (card/UPI: once the payment is verified)
    const invoice = await autoInvoice(booking);

    return sendSuccess(res, 201, 'Order placed successfully', {
      booking: {
        id: booking.id,
        orderNumber: booking.orderNumber,
        status: booking.status,
        location: location ? { id: location.id, name: location.name, phone: location.phone } : null,
        pickupDate: booking.pickupDate,
        timeSlot: timeSlot.label,
        subtotal,
        discount,
        promoDiscount,
        memberDiscount,
        membership,
        deliveryFee,
        total: parseFloat(booking.total),
        paymentStatus: booking.paymentStatus,
        estimatedDeliveryDate: booking.estimatedDeliveryDate,
        invoiceNumber: invoice?.invoiceNumber || null,
      },
      // Present for card/UPI: with gateway 'razorpay' open Razorpay Checkout, then call
      // /bookings/:id/verify-payment; else open checkoutUrl, then ask /payments/checkout/:checkoutId
      payment,
    });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

/**
 * POST /api/v1/bookings/:id/verify-payment
 * Confirm a card/UPI booking after Razorpay Checkout succeeds
 */
const verifyBookingPayment = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const booking = await Booking.findOne({
      where: { id: req.params.id, userId: req.user.id },
      lock: t.LOCK.UPDATE,
      transaction: t,
    });
    if (!booking) {
      await t.rollback();
      return sendError(res, 404, 'Booking not found');
    }
    if (!['card', 'upi'].includes(booking.paymentMethod)) {
      await t.rollback();
      return sendError(res, 400, 'This booking does not use online payment');
    }
    if (booking.paymentStatus === 'paid') {
      await t.rollback();
      return sendSuccess(res, 200, 'Payment already verified', { id: booking.id, status: booking.status, paymentStatus: booking.paymentStatus });
    }
    if (booking.status === 'cancelled') {
      await t.rollback();
      return sendError(res, 400, 'This booking has been cancelled');
    }

    const order = await paymentService.verifyPaidOrder(req.body);
    if (order.notes?.purpose !== 'booking' || order.notes?.bookingId !== booking.id) {
      await t.rollback();
      return sendError(res, 400, 'Payment does not belong to this booking');
    }
    // The Razorpay order was created for the balance due (the full total unless part was paid already)
    const due = toPaise(booking.total) - toPaise(booking.amountPaid);
    if (order.amount !== due) {
      await t.rollback();
      return sendError(res, 400, 'Paid amount does not match the amount due');
    }

    const wasPending = booking.status === 'pending';
    // Recorded by Razorpay payment id, so the webhook for the same payment won't add it again
    const recorded = await ledger.recordPayment(booking, {
      amount: order.amount / 100, method: 'razorpay', source: 'online', gatewayOrderId: req.body.razorpayOrderId, gatewayPaymentId: req.body.razorpayPaymentId,
    }, t);
    // Paying a pending order confirms it; an order the store already accepted / confirmed keeps its status
    if (booking.paymentStatus === 'paid' && wasPending) booking.status = 'confirmed';
    await booking.save({ transaction: t });

    // The promo is counted with the payment that makes the order paid, whatever its status (never twice: see
    // countPromoOnPayment). The order was unpaid until now (a paid one returned above), under the row lock.
    await countPromoOnPayment(booking, { wasPaid: false, wasPending, recorded }, t);

    await t.commit();
    const invoice = await autoInvoice(booking);
    return sendSuccess(res, 200, 'Payment verified', {
      id: booking.id, status: booking.status, paymentStatus: booking.paymentStatus, ...ledger.paymentSummary(booking), invoiceNumber: invoice?.invoiceNumber || booking.invoiceNumber || null,
    });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

// Store panel users (owner, manager, counter and workshop staff) see the store's orders; anyone else only their own
const isStaff = (user) => isStoreRole(user.role);
const LOCATION_SUMMARY = { model: Location, as: 'location', attributes: ['id', 'name', 'code'] };

/**
 * GET /api/v1/bookings
 * Get bookings - admin sees all (or the switcher's location), a branch manager
 * sees their location, a customer sees their own.
 * ?status= one status or several (comma separated). Staff can also filter with ?search= (order number, customer
 * name or mobile), ?dateFrom= / ?dateTo= (order date), ?driverId=, ?orderType= and ?stage=new|accepted (the
 * Orders page tabs; ANDed with ?status=), and the other filters in staffOrderFilters; staff results include
 * the delivery partner.
 * ?page= (from 1, default 1) and ?limit= (default 10, at most 100: more is capped); a value that isn't a
 * number gives page 1 / 10 per page.
 * Order of the list: a staff search's exact order / invoice number first; then by scheduled pickup
 * (?sort=pickup, staff), or, when every asked status is delivered or collected, by when the order was handed
 * over (latest first, orders without a handover time last); then newest placed first; then by id, so pages
 * never repeat or skip an order.
 */
const getBookings = async (req, res, next) => {
  try {
    const { page, limit, status } = req.query;
    const lim = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const pg = Math.max(parseInt(page, 10) || 1, 1);
    const offset = (pg - 1) * lim;

    let where;
    if (isStaff(req.user)) {
      const filters = staffOrderFilters(req);
      if (filters.error) return sendError(res, 422, filters.error);
      where = filters.where;
    } else {
      where = { userId: req.user.id };
    }
    const statuses = String(status || '').split(',').map(s => s.trim()).filter(Boolean);
    if (statuses.some(s => !Object.values(ORDER_STATUS).includes(s))) return sendError(res, 422, 'Unknown order status');
    if (statuses.length) where.status = statuses.length === 1 ? statuses[0] : statuses;

    // ?sort=pickup (staff): by scheduled pickup date, for the Schedule Pickup bookings list. Delivered / collected
    // lists (the Orders page's Completed tab): by the handover time, whichever of the two the order has.
    const handoverOrder = isStaff(req.user) && req.query.sort === 'pickup' ? [['pickupDate', 'ASC'], [{ model: TimeSlot, as: 'timeSlot' }, 'startTime', 'ASC']]
      : statuses.length && statuses.every(s => ['delivered', 'collected'].includes(s))
        ? [[sequelize.literal('COALESCE("Booking"."delivered_at", "Booking"."collected_at")'), 'DESC NULLS LAST']] : [];

    // A staff search lists the order or invoice whose number is exactly the text first (found by id; the list
    // query is a plain join, items come in a separate query, so "Booking" is the bookings table here)
    const term = isStaff(req.user) ? searchTerm(req.query.search) : '';
    let exactFirst = [];
    if (term) {
      const exact = await Booking.findAll({
        // "17" or "#17" is order 0017 (order numbers are zero-padded to 4 digits)
        where: { [Op.and]: [where, { [Op.or]: [{ orderNumber: /^\d{1,3}$/.test(term) ? [term, term.padStart(4, '0')] : term }, { invoiceNumber: { [Op.iLike]: likeText(term) } }] }] },
        attributes: ['id'], limit: 20, raw: true,
      });
      if (exact.length) exactFirst = [[sequelize.literal(`CASE WHEN "Booking"."id" IN (${exact.map(e => sequelize.escape(e.id)).join(', ')}) THEN 0 ELSE 1 END`), 'ASC']];
    }

    const { rows, count } = await Booking.findAndCountAll({
      where,
      include: [
        // separate: items in their own query, so Booking isn't wrapped in a LIMIT subquery (orders on included
        // columns, such as the pickup slot, then apply before the page is cut)
        { model: BookingItem, as: 'items', separate: true },
        // staff cards show the slot's start time ("Pickup today, 10 AM"); customers' responses stay as they were
        { model: TimeSlot, as: 'timeSlot', attributes: isStaff(req.user) ? ['label', 'startTime', 'endTime'] : ['label'] },
        LOCATION_SUMMARY,
        ...(isStaff(req.user) ? [
          { model: User, as: 'driver', attributes: ['id', 'name', 'phone'] },
          { model: Address, as: 'address', attributes: ['addressLine', 'city', 'pincode', 'label'] }, // the area on the order cards
        ] : []),
      ],
      distinct: true,
      order: [...exactFirst, ...handoverOrder, ['created_at', 'DESC'], ['id', 'ASC']],
      limit: lim,
      offset,
    });

    // Staff lists also show failed pickup / delivery attempts reported from the driver app, and the order card
    // fields (services, area, process stage, balance due: services/order-card.service.js)
    let bookings = rows;
    if (isStaff(req.user)) {
      const [summaries, cards] = await Promise.all([failureSummaries(rows.map(b => b.id)), orderCardExtras(rows)]);
      const links = await invoiceLinks(req, rows);
      bookings = cards.map(b => ({ ...b, failedAttempts: 0, lastFailure: null, ...summaries.get(b.id), invoiceUrl: links.get(b.id) || null }));
    }

    return sendSuccess(res, 200, 'Bookings fetched', {
      bookings,
      total: count,
      page: pg,
      totalPages: Math.ceil(count / lim),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/bookings/:id
 * Get single booking detail
 */
const getBookingById = async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return sendError(res, 404, 'Booking not found');
    const where = { id: req.params.id };
    if (!isStaff(req.user)) {
      where.userId = req.user.id;
    }
    const booking = await Booking.findOne({
      where,
      include: [
        { model: BookingItem, as: 'items' },
        { model: TimeSlot, as: 'timeSlot', attributes: isStaff(req.user) ? ['label', 'startTime', 'endTime'] : ['label'] },
        { model: Address, as: 'address', attributes: ['fullName', 'phone', 'addressLine', 'city', 'state', 'pincode', 'label'] },
        { ...LOCATION_SUMMARY, attributes: ['id', 'name', 'code', 'phone'] },
        ...(isStaff(req.user) ? [{ model: User, as: 'driver', attributes: ['id', 'name', 'phone'] }] : []),
      ],
    });

    if (!booking || !canAccessLocation(req, booking.locationId)) return sendError(res, 404, 'Booking not found');
    // When each step happened (status changes recorded by staff and the driver app)
    const timeline = await customerTimeline(booking.id);
    const invoice = await Invoice.findOne({ where: { bookingId: booking.id, status: 'issued' }, attributes: ['id', 'invoiceNumber', 'total', 'issuedAt'] });
    return sendSuccess(res, 200, 'Booking fetched', { ...booking.toJSON(), items: await namedItems(booking.items), timeline, payment: ledger.paymentSummary(booking), invoice,
      ...(isStaff(req.user) && { invoiceUrl: (await invoiceLinks(req, [booking])).get(booking.id) || null }) });
  } catch (error) {
    next(error);
  }
};

/**
 * Cancel a booking and refund what was paid for it to the user's wallet.
 * The caller must hold a row lock on the booking inside transaction `t`.
 * Card/UPI payments are refunded to the wallet as well: the booking doesn't keep
 * the Razorpay payment id, so the gateway refund API can't be called for it.
 * Store (offline) orders are paid at the counter and refunded there, not here.
 */
const cancelWithRefund = async (booking, t) => {
  let refundedAmount = 0;
  const total = parseFloat(booking.total);
  const refundable = booking.orderType === 'online'
    && booking.paymentStatus === 'paid'
    && ['wallet', 'card', 'upi'].includes(booking.paymentMethod)
    && booking.userId
    && total > 0;

  if (refundable) {
    await refundToWallet(booking.userId, total, booking.id, t, `Refund for cancelled order #${booking.orderNumber}`);
    booking.paymentStatus = 'refunded';
    refundedAmount = total;
  }

  booking.status = 'cancelled';
  await booking.save({ transaction: t });
  return refundedAmount;
};

/**
 * PATCH /api/v1/bookings/:id/cancel
 * The customer cancels their own app order (optional body { reason }); recorded in the order history
 */
const cancelBooking = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    // Lock the booking so a repeated cancel (or a status change) can't refund it twice
    const booking = await Booking.findOne({
      where: { id: req.params.id, userId: req.user.id },
      lock: t.LOCK.UPDATE,
      transaction: t,
    });
    if (!booking) {
      await t.rollback();
      return sendError(res, 404, 'Booking not found');
    }

    if (booking.orderType === 'offline') {
      await t.rollback();
      return sendError(res, 400, 'Store orders can only be cancelled at the store');
    }
    if (!['pending', 'confirmed'].includes(booking.status)) {
      await t.rollback();
      return sendError(res, 400, 'Booking cannot be cancelled at this stage');
    }

    const fromStatus = booking.status;
    const refundedAmount = await cancelWithRefund(booking, t);
    // The order history records who cancelled and when, in the same transaction (admin Order history; the
    // Cancellations report tells customer cancels from staff ones by the actor's role)
    const rawReason = req.body && typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    const reason = Array.from(rawReason).slice(0, 255).join('').trim();
    await recordStaffEvent({
      bookingId: booking.id,
      actorId: req.user.id,
      type: 'status',
      fromStatus,
      toStatus: 'cancelled',
      reason: reason || null,
      note: 'Cancelled by the customer in the app',
    }, t);
    await t.commit();

    return sendSuccess(res, 200, refundedAmount > 0 ? `Booking cancelled. ₹${refundedAmount} refunded to your wallet` : 'Booking cancelled', {
      id: booking.id,
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      refundedAmount,
    });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

/**
 * PATCH /api/v1/bookings/:id/status
 * Update booking status (the owner, or a branch user of its location; the moves each level may make are in
 * utils/roles.js canMoveStatus)
 */
const updateBookingStatus = async (req, res, next) => {
  const t = await sequelize.transaction();
  try {
    const booking = await Booking.findByPk(req.params.id, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking || !canAccessLocation(req, booking.locationId)) {
      await t.rollback();
      return sendError(res, 404, 'Booking not found');
    }

    const { status } = req.body;
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    const note = typeof req.body.note === 'string' ? req.body.note.trim() : '';

    // The handover is confirmed through /admin/bookings/:id/deliver or /collect, which record who received it
    if (status === 'delivered' || status === 'collected') {
      await t.rollback();
      return booking.status === status
        ? sendError(res, 409, `Order ${booking.orderNumber} is already ${status}`)
        : sendError(res, 400, `Use "Confirm ${status}" so the handover is recorded`);
    }
    if (!canChangeStatus(booking.status, status)) {
      await t.rollback();
      return sendError(res, 400, `Cannot change status from ${booking.status} to ${status}`);
    }
    // Each store level makes only its own moves (Workshop Staff: start cleaning / mark ready; only the owner and
    // the manager cancel)
    if (!canMoveStatus(req.user.role, booking.status, status)) {
      await t.rollback();
      return sendError(res, 403, `Your role can't move an order from ${booking.status} to ${status}`);
    }
    // Cancelling, and sending an order back to Ready, need a reason for the history
    const needsReason = booking.status !== status && (status === 'cancelled' || ORDER_STATUS_BACKWARD.includes(`${booking.status}>${status}`));
    if (needsReason && (reason.length < 3 || reason.length > 255)) {
      await t.rollback();
      return sendError(res, 422, status === 'cancelled' ? 'Give a reason for cancelling the order' : 'Give a reason for sending the order back to Ready');
    }
    if (note.length > 500) {
      await t.rollback();
      return sendError(res, 422, 'Notes can be at most 500 characters');
    }

    const fromStatus = booking.status;
    if (status === 'cancelled' && booking.status !== 'cancelled') {
      await cancelWithRefund(booking, t);
    } else {
      booking.status = status;
      if (status === 'in_process' && fromStatus !== status) booking.processStep = null; // cleaning starts at the first step
      await booking.save({ transaction: t });
    }
    // Staff changes go into the order's history next to the driver's (shown on Order Status)
    let event = null;
    if (fromStatus !== status) {
      event = await recordStaffEvent({
        bookingId: booking.id, actorId: req.user.id, type: 'status', fromStatus, toStatus: status, reason: reason || null, note: note || null,
      }, t);
    }

    await t.commit();
    // undoEventId: a wrong tap can be undone right after (POST /admin/bookings/:id/undo)
    return sendSuccess(res, 200, 'Status updated', { ...booking.toJSON(), undoEventId: event && status !== 'cancelled' ? event.id : null });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};

/**
 * GET /api/v1/bookings/:id/invoice — the customer's invoice for their own order (with payments)
 * GET /api/v1/bookings/:id/invoice-link — a 30-minute link to the printable invoice (view, save as PDF, share)
 */
const ownInvoice = async (req) => {
  // Invoices are the front desk's (like /admin/bookings/:id/invoice): Workshop Staff don't see them
  if (isStaff(req.user) && !FRONT.includes(req.user.role)) return { error: [403, 'You do not have permission to perform this action'] };
  const where = { id: req.params.id };
  if (!isStaff(req.user)) where.userId = req.user.id;
  const booking = await Booking.findOne({ where });
  if (!booking || !canAccessLocation(req, booking.locationId)) return { error: [404, 'Booking not found'] };
  const invoice = await Invoice.findOne({ where: { bookingId: booking.id, status: 'issued' } });
  if (!invoice) return { error: [404, invoiceBlocker(booking) ? `Invoice not ready: ${invoiceBlocker(booking)}` : 'Invoice not ready yet'] };
  return { booking, invoice };
};

const getMyInvoice = async (req, res, next) => {
  try {
    const { error, invoice } = await ownInvoice(req);
    if (error) return sendError(res, ...error);
    return sendSuccess(res, 200, 'Invoice fetched', await invoiceView(invoice));
  } catch (error) {
    next(error);
  }
};

const getMyInvoiceLink = async (req, res, next) => {
  try {
    const { error, invoice } = await ownInvoice(req);
    if (error) return sendError(res, ...error);
    const { invoiceLink } = require('./billing.controller');
    return sendSuccess(res, 200, 'Invoice link', { invoiceNumber: invoice.invoiceNumber, url: invoiceLink(req, invoice.id, { size: req.query.size }), expiresInMinutes: 30 });
  } catch (error) {
    next(error);
  }
};

module.exports = { getMyInvoice, getMyInvoiceLink, getAvailableDates, getTimeSlots, confirmBooking, verifyBookingPayment, getBookings, getBookingById, cancelBooking, updateBookingStatus };
