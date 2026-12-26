const { Op } = require('sequelize');
const { sequelize } = require('../config/db');
const { Booking, BookingItem } = require('../models/booking.model');
const { Item } = require('../models/category.model');
const BookingEvent = require('../models/booking-event.model');
const { TAX } = require('../config/store-country');
const Address = require('../models/address.model');
const User = require('../models/user.model');
const GstSettings = require('../models/gst-settings.model');
const { Location } = require('../models/location.model');
const { Invoice, BookingGarment, Service } = require('../models/billing.model');
const { nextInvoiceNumber } = require('./location.service');
const { getEffectiveSettings } = require('./invoice-settings.service');
const { paymentSummary, paymentHistory } = require('./payment-ledger.service');
const { toPaise, fromPaise, gstOn } = require('../utils/money');
const { placeText, stateOf } = require('../utils/place');

const invoiceError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const SOURCE_LABELS = { app: 'Customer app', pickup: 'Scheduled pickup', pos: 'Store counter', partner_app: 'Pickup partner', admin: 'Admin panel' };

/**
 * Why an order can't be invoiced yet (null when it can). Invoices are only issued for a final price:
 * app orders once confirmed (card/UPI after the payment is verified), bulk pickups once billed,
 * garment-priced orders once pricing is finalized.
 */
const invoiceBlocker = (booking) => {
  if (booking.status === 'cancelled') return 'The order is cancelled';
  if (!booking.locationId) return 'Assign the order to a store first (each store has its own invoice series)';
  if (booking.pricingStatus === 'pending') return 'Finish garment pricing first';
  if (booking.bookingType === 'bulk_pickup' && !(toPaise(booking.total) > 0)) return 'Bill the pickup after counting the clothes first';
  if (booking.orderType === 'online' && ['card', 'upi'].includes(booking.paymentMethod) && booking.status === 'pending' && booking.paymentStatus !== 'paid') {
    return 'Waiting for the online payment to be confirmed';
  }
  if (!(toPaise(booking.total) > 0)) return 'Nothing to invoice: the order total is zero';
  return null;
};

const describe = (g) => [g.color, g.brand, g.fabric, g.size].filter(Boolean).join(' · ');

/**
 * Invoice lines. Garment-priced orders list each garment (identical garments with the same service, price,
 * discount and charges are grouped); other orders list their booking items. The names in Arabic and the item's picture
 * are kept too, as they are now: an invoice doesn't change with the catalogue.
 */
const buildLines = (booking, items, garments, services, catalogue) => {
  const serviceNames = new Map(services.map(s => [s.id, s.name]));
  const serviceArabic = new Map(services.map(s => [s.id, s.nameAr]));
  const more = (row) => {
    const item = catalogue.get(row.itemId);
    const nameAr = item?.nameAr && item.name === row.name ? item.nameAr : null; // not of one renamed on the order
    const serviceAr = serviceArabic.get(row.serviceId);
    return { ...(nameAr && { nameAr }), ...(serviceAr && { serviceAr }), ...(item?.imageUrl && { image: item.imageUrl }) };
  };
  // Billed by weight: the invoice prints "(9 clothes) 2.5 kg" at the price of 1 kg (none when the amount was set by hand)
  const weight = (row) => (row.kg ? { kg: Number(row.kg), kgRate: row.kgRate === null ? null : Number(row.kgRate), ...(row.pieces && { pieces: row.pieces }) } : {});
  const useGarments = garments.length > 0 && (booking.pricingStatus === 'finalized' || booking.orderType === 'offline');
  if (!useGarments) {
    return items.map((i, idx) => ({
      sn: idx + 1,
      name: i.name,
      service: serviceNames.get(i.serviceId) || null,
      serviceId: i.serviceId || null,
      description: [i.garmentColor || i.color, i.size].filter(Boolean).join(' · ') || null,
      quantity: i.quantity,
      unitPrice: fromPaise(toPaise(i.price)),
      discount: 0,
      extraCharges: 0,
      lineTotal: fromPaise(toPaise(i.lineTotal)),
      ...weight(i),
      tags: [],
      ...more(i),
    }));
  }
  const groups = new Map();
  for (const g of garments) {
    const key = [g.name, g.serviceId, toPaise(g.price), toPaise(g.discount), toPaise(g.extraCharges), describe(g), g.kg ? g.id : ''].join('|');
    if (!groups.has(key)) groups.set(key, { g, count: 0, tags: [] });
    const group = groups.get(key);
    group.count += 1;
    group.tags.push(g.tagNumber);
  }
  return [...groups.values()].map(({ g, count, tags }, idx) => ({
    sn: idx + 1,
    name: g.name,
    service: serviceNames.get(g.serviceId) || null,
    serviceId: g.serviceId || null,
    description: describe(g) || null,
    quantity: count,
    unitPrice: fromPaise(toPaise(g.price)),
    discount: fromPaise(toPaise(g.discount) * count),
    extraCharges: fromPaise(toPaise(g.extraCharges) * count),
    lineTotal: fromPaise(toPaise(g.lineTotal) * count),
    ...weight(g),
    tags,
    ...more(g),
  }));
};

/**
 * Tax for an order. Store (POS) bills keep the GST worked out at the counter. App and pickup orders were
 * charged without GST added, so their GST is shown as included in the amount charged (never changing it).
 */
const taxFor = (booking, gst) => {
  const total = toPaise(booking.total);
  const base = toPaise(booking.subtotal) - toPaise(booking.discount) + toPaise(booking.deliveryFee);
  let taxMode = 'none';
  let gstRate = 0;
  let tax = 0;
  let cgst = 0;
  let sgst = 0;
  if (booking.orderType === 'offline') {
    tax = toPaise(booking.gstAmount);
    if (tax > 0) {
      // Exclusive when the bill added GST on top of the amount (whatever the setting is today)
      taxMode = Math.abs(total - (base + tax)) <= Math.abs(total - base) ? 'exclusive' : 'inclusive';
      gstRate = Number(booking.gstRate) || 0;
      cgst = toPaise(booking.cgst);
      sgst = tax - cgst;
    }
  } else if (gst && gst.isEnabled && Number(gst.gstRate) > 0) {
    const t = gstOn(base, Number(gst.gstRate), 'inclusive');
    taxMode = 'inclusive';
    gstRate = Number(gst.gstRate);
    ({ tax, cgst, sgst } = t);
  }
  const taxable = taxMode === 'exclusive' ? base : base - tax;
  return { taxMode, gstRate, taxable, tax, cgst, sgst, roundOff: total - taxable - tax };
};

/** Seller, customer and display settings copied into the invoice so later settings changes don't alter it */
const snapshot = async (booking, transaction) => {
  const [location, settings, gst, address, user] = await Promise.all([
    Location.findByPk(booking.locationId, { transaction }),
    getEffectiveSettings(booking.locationId, transaction),
    GstSettings.findOne({ transaction }),
    booking.addressId ? Address.findByPk(booking.addressId, { transaction }) : null,
    booking.userId ? User.findByPk(booking.userId, { attributes: ['name', 'phone', 'email'], transaction }) : null,
  ]);
  const seller = {
    companyName: settings.companyName || gst?.businessName || process.env.APP_NAME || 'N Clean Laundry',
    legalName: settings.legalName || gst?.businessName || '',
    branchName: location?.name || '',
    branchCode: location?.code || '',
    address: (location && placeText(location)) || settings.address || gst?.businessAddress || '',
    state: stateOf(location),
    phone: location?.phone || settings.phone || gst?.businessPhone || '',
    email: location?.email || settings.email || '',
    website: settings.website || '',
    gstin: location?.gstin || settings.gstin || gst?.gstin || '',
    hsnCode: (TAX.split && gst?.hsnCode) || '',
    logoUrl: settings.logoUrl || '',
    signatureUrl: settings.signatureUrl || '',
    sealUrl: settings.sealUrl || '',
  };
  const customer = {
    name: booking.customerName || address?.fullName || user?.name || 'Walk-in customer',
    phone: booking.customerPhone || address?.phone || user?.phone || '',
    email: user?.email || '',
    address: address ? placeText(address) : '',
    state: stateOf(address),
  };
  const meta = {
    title: settings.invoiceTitle,
    template: settings.template,
    paperSize: settings.paperSize,
    copies: settings.copies,
    fontSize: settings.fontSize,
    marginMm: settings.marginMm,
    dateFormat: settings.dateFormat,
    header: settings.header,
    footer: settings.footer,
    terms: settings.terms,
    instructions: settings.instructions,
    thankYou: settings.thankYou,
    show: settings.show,
    orderNumber: booking.orderNumber,
    orderSource: SOURCE_LABELS[booking.orderSource] || (booking.orderType === 'offline' ? 'Store counter' : 'Customer app'),
    paymentMethod: booking.paymentMethodDetail || booking.paymentMethod,
    pickupDate: booking.pickupDate || null,
    deliveryDate: booking.estimatedDeliveryDate || null,
    placeOfSupply: customer.state || seller.state || '',
    orderDate: booking.get('created_at') || booking.createdAt || null,
  };
  return { seller, customer, meta, gst, settings };
};

/** Next sequence number for a store (or the booking's legacy POS number on first use) */
const numberFor = async (booking, transaction) => {
  if (booking.invoiceNumber) {
    const taken = await Invoice.findOne({ where: { invoiceNumber: booking.invoiceNumber }, transaction });
    if (!taken) return booking.invoiceNumber; // a POS bill numbered before invoice records existed
  }
  return nextInvoiceNumber(booking.locationId, transaction);
};

const linesFor = async (booking, transaction) => {
  const [items, garments, services] = await Promise.all([
    BookingItem.findAll({ where: { bookingId: booking.id }, order: [['created_at', 'ASC']], transaction }),
    BookingGarment.findAll({ where: { bookingId: booking.id }, order: [['sequence', 'ASC']], transaction }),
    Service.findAll({ attributes: ['id', 'name', 'nameAr'], transaction }),
  ]);
  const ids = [...new Set([...items, ...garments].map(r => r.itemId).filter(Boolean))];
  const catalogue = ids.length ? await Item.findAll({ where: { id: ids }, attributes: ['id', 'name', 'nameAr', 'imageUrl'], transaction }) : [];
  return buildLines(booking, items, garments, services, new Map(catalogue.map(i => [i.id, i])));
};

const lineKey = (lines, service) => JSON.stringify((lines || []).map(l => [l.name, l[service], l.quantity, toPaise(l.unitPrice), toPaise(l.discount), toPaise(l.lineTotal), l.kg || 0, l.pieces || 0]));

/**
 * Do the issued lines still say the same? Services are compared by id, so renaming one doesn't replace invoices;
 * lines issued before ids were kept on them only have the name.
 */
const sameLines = (issued, now) => {
  const by = (issued || []).every(l => l.serviceId !== undefined) ? 'serviceId' : 'service';
  return lineKey(issued, by) === lineKey(now, by);
};

/** The order's current (issued) invoice, or null */
const currentInvoice = (bookingId, transaction) => Invoice.findOne({ where: { bookingId, status: 'issued' }, transaction });

/**
 * Issue the order's invoice, or return the one already issued (idempotent: repeated clicks, retries and the
 * automatic triggers never create a second one). Locks the booking row; pass an outer transaction to join it.
 * Returns { invoice, created }.
 */
const issueInvoice = async (bookingId, { actorId = null, transaction = null, revision = 1, supersedesId = null } = {}) => {
  const run = async (t) => {
    const booking = await Booking.findByPk(bookingId, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking) throw invoiceError(404, 'Order not found');
    const existing = await currentInvoice(booking.id, t);
    if (existing) return { invoice: existing, created: false };
    const blocker = invoiceBlocker(booking);
    if (blocker) throw invoiceError(409, blocker);

    const lines = await linesFor(booking, t);
    const { seller, customer, meta, gst } = await snapshot(booking, t);
    const tax = taxFor(booking, gst);
    const invoiceNumber = await numberFor(booking, t);

    const invoice = await Invoice.create({
      bookingId: booking.id,
      locationId: booking.locationId,
      invoiceNumber,
      revision,
      supersedesId,
      status: 'issued',
      source: booking.orderSource || (booking.orderType === 'offline' ? 'pos' : 'app'),
      taxMode: tax.taxMode,
      issuedAt: new Date(),
      issuedBy: actorId,
      subtotal: booking.subtotal,
      discount: booking.discount,
      deliveryFee: booking.deliveryFee,
      taxableAmount: fromPaise(tax.taxable),
      gstRate: tax.gstRate,
      cgst: fromPaise(tax.cgst),
      sgst: fromPaise(tax.sgst),
      igst: 0,
      taxTotal: fromPaise(tax.tax),
      roundOff: fromPaise(tax.roundOff),
      total: booking.total,
      totalGarments: lines.reduce((s, l) => s + (Number(l.pieces || l.quantity) || 0), 0),
      lines,
      seller,
      customer,
      meta,
    }, { transaction: t });

    booking.invoiceNumber = invoiceNumber;
    // App and pickup orders keep 0 in the booking's GST fields: their GST is included in the price and recorded on
    // the invoice. Filling the booking fields would make the apps and the order screens show it as an extra charge.
    await booking.save({ transaction: t });
    await BookingEvent.create({
      bookingId: booking.id, actorId, type: 'invoice', note: `Invoice ${invoiceNumber} issued${revision > 1 ? ` (revision ${revision})` : ''}`, amount: booking.total,
    }, { transaction: t });
    return { invoice, created: true };
  };
  if (transaction) return run(transaction);
  return sequelize.transaction(run);
};

/**
 * Cancel an issued invoice with a reason (it stays on record), optionally issuing a corrected revision with a
 * new number. Returns { cancelled, invoice } where invoice is the new revision (or null).
 */
const cancelInvoice = async (invoiceId, { reason, reissue = false, actorId = null, transaction = null } = {}) => {
  const run = async (t) => {
    const invoice = await Invoice.findByPk(invoiceId, { lock: t.LOCK.UPDATE, transaction: t });
    if (!invoice) throw invoiceError(404, 'Invoice not found');
    if (invoice.status !== 'issued') throw invoiceError(409, `Invoice ${invoice.invoiceNumber} is already ${invoice.status}`);
    const booking = await Booking.findByPk(invoice.bookingId, { lock: t.LOCK.UPDATE, transaction: t });
    invoice.status = 'cancelled';
    invoice.cancelReason = String(reason).slice(0, 255);
    invoice.cancelledAt = new Date();
    invoice.cancelledBy = actorId;
    await invoice.save({ transaction: t });
    booking.invoiceNumber = null;
    await booking.save({ transaction: t });
    await BookingEvent.create({ bookingId: booking.id, actorId, type: 'invoice', note: `Invoice ${invoice.invoiceNumber} cancelled`, reason: invoice.cancelReason }, { transaction: t });
    let next = null;
    if (reissue) {
      ({ invoice: next } = await issueInvoice(booking.id, { actorId, transaction: t, revision: invoice.revision + 1, supersedesId: invoice.id }));
    }
    return { cancelled: invoice, invoice: next };
  };
  if (transaction) return run(transaction);
  return sequelize.transaction(run);
};

/**
 * After an order is re-priced: issue its invoice, or replace an issued one whose total no longer matches
 * (cancel + reissue as a new revision). Never throws for orders that can't be invoiced yet.
 */
const syncInvoiceAfterPricing = async (booking, { actorId, reason, transaction }) => {
  const existing = await currentInvoice(booking.id, transaction);
  if (existing) {
    // Same total and the same lines: the issued invoice is still right
    const same = toPaise(existing.total) === toPaise(booking.total) && sameLines(existing.lines, await linesFor(booking, transaction));
    if (same) return { invoice: existing, created: false };
    const { invoice } = await cancelInvoice(existing.id, { reason, reissue: true, actorId, transaction });
    return { invoice, created: true, replaced: existing.invoiceNumber };
  }
  if (invoiceBlocker(booking)) return { invoice: null, created: false };
  return issueInvoice(booking.id, { actorId, transaction });
};

/** Invoice plus the order's live payment position and history (payments made after issue show up too) */
const invoiceView = async (invoice) => {
  const booking = await Booking.findByPk(invoice.bookingId, { attributes: ['id', 'orderNumber', 'total', 'amountPaid', 'paymentStatus', 'status', 'paymentMethod', 'paymentMethodDetail'] });
  const payments = await paymentHistory(invoice.bookingId);
  const summary = paymentSummary(booking);
  const revisions = await Invoice.findAll({
    where: { bookingId: invoice.bookingId },
    attributes: ['id', 'invoiceNumber', 'revision', 'status', 'issuedAt', 'cancelReason', 'cancelledAt', 'total'],
    order: [['revision', 'ASC']],
  });
  return {
    ...invoice.toJSON(),
    orderStatus: booking.status,
    payment: summary,
    payments: payments.map(p => ({
      id: p.id, kind: p.kind, amount: Number(p.amount), method: p.method, source: p.source, status: p.status,
      reference: p.reference, gatewayPaymentId: p.gatewayPaymentId, at: p.get('created_at'),
    })),
    revisions,
  };
};

/** Orders that should have an invoice but don't (for the recovery screen), newest first */
const findMissingInvoices = async (scopeWhere = {}, limit = 200) => {
  const rows = await Booking.findAll({
    where: {
      ...scopeWhere,
      status: { [Op.ne]: 'cancelled' },
      [Op.and]: [sequelize.literal(`NOT EXISTS (SELECT 1 FROM invoices i WHERE i.booking_id = "Booking"."id" AND i.status = 'issued')`)],
    },
    attributes: ['id', 'orderNumber', 'invoiceNumber', 'orderType', 'bookingType', 'orderSource', 'status', 'paymentStatus', 'paymentMethod', 'total', 'locationId', 'pricingStatus', 'customerName', 'created_at'],
    order: [['created_at', 'DESC']],
    limit,
  });
  return rows.map(b => ({ ...b.toJSON(), blocker: invoiceBlocker(b) }));
};

module.exports = {
  invoiceBlocker, buildLines, taxFor, issueInvoice, cancelInvoice, syncInvoiceAfterPricing, currentInvoice, invoiceView, findMissingInvoices, SOURCE_LABELS,
};
