const { Op } = require('sequelize');
const { Booking, BookingItem } = require('../models/booking.model');
const BookingEvent = require('../models/booking-event.model');
const GstSettings = require('../models/gst-settings.model');
const { Item } = require('../models/category.model');
const { Location } = require('../models/location.model');
const { BookingGarment, GarmentEvent, Service, ServiceItemPrice } = require('../models/billing.model');
const PosDraft = require('../models/pos-draft.model');
const { getPriceOverrides, priceAt } = require('./location.service');
const { getEffectiveSettings } = require('./invoice-settings.service');
const { syncBookingPayment } = require('./payment-ledger.service');
const { syncInvoiceAfterPricing } = require('./invoice.service');
const { toPaise, fromPaise, isAmount, gstOn, roundToRupee } = require('../utils/money');
const { byWeight } = require('../utils/weight');

const GARMENT_STATUSES = ['received', 'washing', 'dry_cleaning', 'ironing', 'quality_check', 'packed', 'ready', 'delivered'];
const MAX_PRICE = 100000;
const MAX_PER_ORDER = 500;

const garmentError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const text = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) || null : null);

/** Tag number from the configured format, e.g. NCL-MAIN-0018-003 */
const tagNumberFor = (tagSettings, locationCode, orderNumber, sequence) => (tagSettings.format || '{BRAND}-{BRANCH}-{ORDER}-{SEQ}')
  .replace('{BRAND}', tagSettings.brand || 'NCL')
  .replace('{BRANCH}', (locationCode || 'NA').toUpperCase())
  .replace('{ORDER}', orderNumber)
  .replace('{SEQ}', String(sequence).padStart(3, '0'))
  .slice(0, 48);

/**
 * Default price of an item for a service at a store: the service's own item price, else the store price,
 * else the catalogue price. null when the item isn't offered (or is a custom item with no price).
 */
const defaultPrice = async ({ itemId, serviceId, locationId }, transaction) => {
  if (!itemId) return null;
  if (serviceId) {
    const sp = await ServiceItemPrice.findOne({ where: { serviceId, itemId }, transaction });
    if (sp) return sp.isAvailable && sp.price !== null ? Number(sp.price) : null;
  }
  const item = await Item.findByPk(itemId, { transaction });
  if (!item) return null;
  const overrides = await getPriceOverrides(locationId, [itemId], transaction);
  return priceAt(item, overrides.get(itemId));
};

/**
 * defaultPrice for many garments at once: give it the items and services involved, get back (itemId, serviceId) →
 * price or null. Items that are no longer in the catalogue have no price; has(itemId) tells whether one still is.
 */
const defaultPriceLookup = async ({ itemIds, serviceIds, locationId }, transaction) => {
  const [items, servicePrices, overrides] = itemIds.length ? await Promise.all([
    Item.findAll({ where: { id: itemIds }, transaction }),
    ServiceItemPrice.findAll({ where: { itemId: itemIds, serviceId: serviceIds }, transaction }),
    getPriceOverrides(locationId, itemIds, transaction),
  ]) : [[], [], new Map()];
  const byId = new Map(items.map(i => [i.id, i]));
  const byService = new Map(servicePrices.map(p => [`${p.serviceId}|${p.itemId}`, p]));
  return {
    has: (itemId) => byId.has(itemId),
    price: (itemId, serviceId) => {
      const item = byId.get(itemId);
      if (!item) return null;
      const own = byService.get(`${serviceId}|${itemId}`);
      if (own) return own.isAvailable && own.price !== null ? Number(own.price) : null;
      return priceAt(item, overrides.get(itemId));
    },
  };
};

/**
 * Refuses items whose price for their service isn't set yet, or that are priced by the service and not offered with it: they can't be billed, whatever price is sent with them.
 * pairs: [{ itemId, serviceId }]; custom items (no itemId) and items that are gone always pass.
 */
const assertPriceSet = async (pairs, transaction) => {
  const itemIds = [...new Set(pairs.map(p => p.itemId).filter(Boolean))];
  if (!itemIds.length) return;
  const [items, rows] = await Promise.all([
    Item.findAll({ where: { id: itemIds }, attributes: ['id', 'name', 'servicePricesOnly'], transaction }),
    ServiceItemPrice.findAll({ where: { itemId: itemIds }, transaction }),
  ]);
  const byId = new Map(items.map(i => [i.id, i]));
  const byPair = new Map(rows.map(r => [`${r.serviceId}|${r.itemId}`, r]));
  const missing = pairs.find(({ itemId, serviceId }) => {
    const row = byPair.get(`${serviceId}|${itemId}`);
    if (!byId.has(itemId)) return false;
    const { servicePricesOnly } = byId.get(itemId);
    return row ? row.price === null || (servicePricesOnly && !row.isAvailable) : servicePricesOnly;
  });
  if (!missing) return;
  if (!missing.serviceId) throw garmentError(422, `Choose a service for ${byId.get(missing.itemId).name}: its price depends on it`);
  const service = await Service.findByPk(missing.serviceId, { attributes: ['name'], transaction });
  if (byPair.get(`${missing.serviceId}|${missing.itemId}`)?.isAvailable === false) throw garmentError(422, `${byId.get(missing.itemId).name} is not offered for ${service?.name || 'this service'}`);
  throw garmentError(422, `The price of ${byId.get(missing.itemId).name} for ${service?.name || 'this service'} is not set yet`);
};

/** What an item costs for this weight; without a weight, its price as it is */
const weightPrice = (price, kg) => (price === null || price === undefined || !kg ? price : byWeight({ kg, kgRate: price }, '', (m) => garmentError(422, m), Infinity).price);

/** Refuses items priced per kg that have no weight: the price of 1 kg would be billed for all of it. list: [{ itemId, kg }] */
const assertWeighed = async (list, transaction) => {
  const itemIds = [...new Set(list.filter(g => g.itemId && !g.kg).map(g => g.itemId))];
  const item = itemIds.length ? await Item.findOne({ where: { id: itemIds, perKg: true }, attributes: ['name'], transaction }) : null;
  if (item) throw garmentError(422, `Enter the weight of ${item.name}: its price is per kg`);
};

const lineTotalPaise = (price, discount, extra) => toPaise(price) - toPaise(discount) + toPaise(extra);

/** Price fields from input, validated against the current values */
const priceFields = (input, current = {}) => {
  const out = {};
  for (const key of ['price', 'discount', 'extraCharges']) {
    if (input[key] === undefined) continue;
    if (!isAmount(input[key], MAX_PRICE)) throw garmentError(422, `${key === 'extraCharges' ? 'Additional charges' : key[0].toUpperCase() + key.slice(1)} must be an amount from 0 to ${MAX_PRICE}`);
    out[key] = fromPaise(toPaise(input[key]));
  }
  const price = out.price ?? Number(current.price ?? 0);
  const discount = out.discount ?? Number(current.discount ?? 0);
  const extra = out.extraCharges ?? Number(current.extraCharges ?? 0);
  if (toPaise(discount) > toPaise(price) + toPaise(extra)) throw garmentError(422, 'The discount can\'t be more than the garment\'s price');
  out.lineTotal = fromPaise(lineTotalPaise(price, discount, extra));
  return out;
};

const ATTRS = { description: 255, brand: 80, fabric: 60, color: 60, size: 30, condition: 60, remarks: 1000 };
const attrFields = (input) => Object.fromEntries(Object.entries(ATTRS).filter(([k]) => input[k] !== undefined).map(([k, max]) => [k, text(input[k], max)]));

/** Lock and load an order for garment work; managers only reach their own store's orders */
const lockBooking = async (bookingId, canAccess, transaction) => {
  const booking = await Booking.findByPk(bookingId, { lock: transaction.LOCK.UPDATE, transaction });
  if (!booking || !canAccess(booking.locationId)) throw garmentError(404, 'Order not found');
  return booking;
};

const assertOpen = (booking) => {
  if (['cancelled', 'delivered', 'collected'].includes(booking.status)) throw garmentError(409, `The order is ${booking.status}; its garments can't change`);
};

/** Price-affecting changes are only allowed until pricing is finalized (reopen it to change prices) */
const assertPricingOpen = (booking) => {
  assertOpen(booking);
  if (booking.pricingStatus === 'finalized') throw garmentError(409, 'Pricing is finalized. Reopen pricing to change garments or prices.');
};

const markPricingOpen = async (booking, transaction) => {
  if (booking.pricingStatus !== 'pending') {
    booking.pricingStatus = 'pending';
    await booking.save({ transaction });
  }
};

/** After the highest number on the order, and after any printed at the counter for a garment that was taken off the bill */
const nextSequence = async (bookingId, transaction) => {
  const [highest, draft] = await Promise.all([
    BookingGarment.max('sequence', { where: { bookingId }, transaction }),
    PosDraft.findOne({ where: { bookingId }, attributes: ['printedTags'], transaction }),
  ]);
  return Math.max(highest || 0, ...(draft?.printedTags || [])) + 1;
};

const logEvent = (garment, type, { from = null, to = null, note = null, actorId = null }, transaction) => GarmentEvent.create({
  garmentId: garment.id, bookingId: garment.bookingId, tagNumber: garment.tagNumber, type,
  fromValue: from === null ? null : String(from).slice(0, 60), toValue: to === null ? null : String(to).slice(0, 60), note, actorId,
}, { transaction });

/** Context needed to number tags for an order */
const tagContext = async (booking, transaction) => {
  const [location, settings] = await Promise.all([
    booking.locationId ? Location.findByPk(booking.locationId, { attributes: ['code'], transaction }) : null,
    getEffectiveSettings(booking.locationId, transaction),
  ]);
  return { code: location?.code || 'NA', tag: settings.tag, settings };
};

/**
 * Create garments for a locked order. specs: [{ itemId?, bookingItemId?, serviceId?, name, price, discount?,
 * extraCharges?, defaultPrice?, sequence?, ...attributes }]. Each gets its own tag and the next sequence, or the one
 * given, with its tagNumber if printed (a counter bill, tags before payment); later garments continue after the highest.
 */
const createGarments = async (booking, specs, actorId, transaction, { clonedFromId = null, eventType = 'created' } = {}) => {
  const existing = await BookingGarment.count({ where: { bookingId: booking.id }, transaction });
  if (existing + specs.length > MAX_PER_ORDER) throw garmentError(422, `An order can have at most ${MAX_PER_ORDER} garments`);
  const ctx = await tagContext(booking, transaction);
  let next = await nextSequence(booking.id, transaction);
  const created = [];
  for (const spec of specs) {
    const sequence = spec.sequence ?? next;
    const prices = priceFields({ price: spec.price, discount: spec.discount ?? 0, extraCharges: spec.extraCharges ?? 0 });
    const garment = await BookingGarment.create({
      bookingId: booking.id,
      bookingItemId: spec.bookingItemId || null,
      itemId: spec.itemId || null,
      serviceId: spec.serviceId || null,
      sequence,
      tagNumber: spec.tagNumber || tagNumberFor(ctx.tag, ctx.code, booking.orderNumber, sequence),
      name: text(spec.name, 120) || 'Garment',
      defaultPrice: spec.defaultPrice ?? null,
      ...prices,
      kg: spec.kg ?? null,
      kgRate: spec.kgRate ?? null,
      pieces: spec.pieces ?? null,
      ...attrFields(spec),
      status: 'received',
      clonedFromId: spec.clonedFromId || clonedFromId,
      createdBy: actorId,
      updatedBy: actorId,
    }, { transaction });
    await logEvent(garment, eventType, { to: garment.price, note: spec.eventNote || null, actorId }, transaction);
    created.push(garment);
    next = Math.max(next, sequence + 1);
  }
  return created;
};

/** Validate a service id (active) or return the default service id when none is given */
const resolveService = async (serviceId, transaction) => {
  if (serviceId) {
    const service = await Service.findOne({ where: { id: serviceId, isActive: true }, transaction });
    if (!service) throw garmentError(422, 'Choose an active service');
    return service.id;
  }
  const def = await Service.findOne({ where: { isDefault: true }, transaction });
  return def?.id || null;
};

/**
 * Add individual garments (quantity copies) to an order. Price defaults to the service / store / catalogue
 * price; custom garments (no itemId) need a name and a price.
 */
const addGarments = async (booking, input, actorId, transaction) => {
  assertPricingOpen(booking);
  const quantity = input.quantity === undefined ? 1 : Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) throw garmentError(422, 'Quantity must be from 1 to 50');
  const serviceId = await resolveService(input.serviceId, transaction);
  let name = text(input.name, 120);
  let itemId = null;
  if (input.itemId) {
    const item = await Item.findByPk(input.itemId, { transaction });
    if (!item) throw garmentError(404, 'Item not found');
    itemId = item.id;
    name = name || item.name;
  }
  if (!name) throw garmentError(422, 'Enter the garment name');
  await assertPriceSet([{ itemId, serviceId }], transaction);
  const def = await defaultPrice({ itemId, serviceId, locationId: booking.locationId }, transaction);
  const price = input.price !== undefined && input.price !== '' && input.price !== null ? input.price : def;
  if (price === null || price === undefined) throw garmentError(422, 'Enter a price for this garment');
  const weighed = byWeight({ kg: input.kg, kgRate: input.kgRate ?? price, pieces: input.pieces }, name, (m) => garmentError(422, m), MAX_PRICE);
  await assertWeighed([{ itemId, kg: weighed?.kg }], transaction);
  const specs = Array.from({ length: quantity }, () => ({ ...input, itemId, serviceId, name, price, kg: null, kgRate: null, pieces: null, ...weighed, defaultPrice: weightPrice(def, weighed?.kg) }));
  const created = await createGarments(booking, specs, actorId, transaction);
  await markPricingOpen(booking, transaction);
  return created;
};

/**
 * Turn an order's quantity lines into individual garments: for each line, the pieces not yet expanded
 * (received quantity if the branch counted it, else the ordered / picked-up quantity). Prices come from the line's
 * unit price, or the default price for lines that had none (bulk pickups, extra pieces found on receiving).
 */
const expandItems = async (booking, { bookingItemId = null } = {}, actorId, transaction) => {
  assertOpen(booking);
  const where = { bookingId: booking.id, ...(bookingItemId ? { id: bookingItemId } : {}) };
  const items = await BookingItem.findAll({ where, order: [['created_at', 'ASC']], transaction });
  if (bookingItemId && !items.length) throw garmentError(404, 'Order line not found');
  const counts = await BookingGarment.findAll({
    where: { bookingId: booking.id, bookingItemId: { [Op.ne]: null } },
    attributes: ['bookingItemId'],
    transaction,
  });
  const done = new Map();
  for (const c of counts) done.set(c.bookingItemId, (done.get(c.bookingItemId) || 0) + 1);

  const defaultService = await resolveService(null, transaction);
  const perKg = new Set((await Item.findAll({ where: { id: items.map(i => i.itemId).filter(Boolean), perKg: true }, attributes: ['id'], transaction })).map(i => i.id));
  const specs = [];
  let repriced = false;
  for (const item of items) {
    const pieces = item.receivedQuantity ?? item.pickupQuantity ?? item.quantity;
    const missing = Math.max(0, (pieces || 0) - (done.get(item.id) || 0));
    if (!missing) continue;
    const serviceId = item.serviceId || defaultService;
    let price = Number(item.price);
    const def = await defaultPrice({ itemId: item.itemId, serviceId, locationId: booking.locationId }, transaction);
    if (!(item.quantity > 0) || !(toPaise(price) > 0)) {
      await assertPriceSet([{ itemId: item.itemId, serviceId }], transaction);
      // Counted, not weighed yet: 0 until its weight is entered (finalizePricing asks for it)
      price = perKg.has(item.itemId) ? 0 : def ?? price ?? 0;
      repriced = true;
    }
    if (pieces !== item.quantity) repriced = true;
    for (let i = 0; i < missing; i += 1) {
      specs.push({
        bookingItemId: item.id, itemId: item.itemId, serviceId, name: item.name, price, defaultPrice: weightPrice(def, item.kg), kg: item.kg, kgRate: item.kgRate, pieces: item.pieces,
        color: item.garmentColor || item.color, size: item.size, condition: item.receiveCondition, remarks: item.itemNote,
      });
    }
  }
  if (!specs.length) return [];
  if (booking.pricingStatus === 'finalized' && repriced) throw garmentError(409, 'Pricing is finalized. Reopen pricing to add garments.');
  const created = await createGarments(booking, specs, actorId, transaction, { eventType: 'expanded' });
  if (repriced || booking.bookingType === 'bulk_pickup') await markPricingOpen(booking, transaction);
  return created;
};

/**
 * Clone (copies the attributes too) or duplicate (category, service and price only) a garment.
 * The copy always gets a new id, sequence and tag; payments and history are never copied.
 */
const cloneGarment = async (garment, booking, { mode = 'clone', count = 1 }, actorId, transaction) => {
  assertPricingOpen(booking);
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > 50) throw garmentError(422, 'Copies must be from 1 to 50');
  const base = {
    itemId: garment.itemId, serviceId: garment.serviceId, name: garment.name, bookingItemId: null,
    price: garment.price, discount: garment.discount, extraCharges: garment.extraCharges, defaultPrice: garment.defaultPrice, kg: garment.kg, kgRate: garment.kgRate, pieces: garment.pieces,
    description: garment.description, clonedFromId: garment.id, eventNote: `${mode === 'clone' ? 'Cloned' : 'Duplicated'} from ${garment.tagNumber}`,
  };
  const spec = mode === 'clone'
    ? { ...base, brand: garment.brand, fabric: garment.fabric, color: garment.color, size: garment.size, condition: garment.condition, remarks: garment.remarks }
    : base;
  const created = await createGarments(booking, Array.from({ length: n }, () => spec), actorId, transaction, { eventType: mode === 'clone' ? 'cloned' : 'duplicated' });
  await markPricingOpen(booking, transaction);
  return created;
};

/** Edit a garment. Price changes are logged (old → new) and reopen pricing; attributes can change any time. */
const updateGarment = async (garment, booking, input, actorId, transaction) => {
  assertOpen(booking);
  const changes = { ...attrFields(input) };
  if (input.name !== undefined) {
    const name = text(input.name, 120);
    if (!name) throw garmentError(422, 'Enter the garment name');
    changes.name = name;
  }
  // A weight, or another price per kg, sets the price; a price set by hand on weighed clothes keeps only the weight
  const kg = input.kg ?? garment.kg;
  const pieces = input.pieces === undefined ? garment.pieces : input.pieces;
  const problem = (m) => garmentError(422, m);
  const weighed = input.kg !== undefined || (input.kgRate !== undefined && kg)
    ? byWeight({ kg, kgRate: input.kgRate ?? garment.kgRate, pieces }, garment.name, problem, MAX_PRICE) : null;
  // The number of clothes is on the invoice too, so it changes like the weight does: while pricing is open
  const recounted = !weighed && kg && input.pieces !== undefined ? byWeight({ kg, kgRate: 0, pieces }, garment.name, problem) : null;
  if (recounted) {
    assertPricingOpen(booking);
    changes.pieces = recounted.pieces;
  }
  if (weighed) {
    input = { ...input, price: weighed.price };
    Object.assign(changes, { kg: weighed.kg, kgRate: weighed.kgRate, pieces: weighed.pieces });
  } else if (input.price !== undefined && garment.kg && toPaise(input.price) !== toPaise(garment.price)) changes.kgRate = null;
  const touchesPrice = ['price', 'discount', 'extraCharges', 'serviceId'].some(k => input[k] !== undefined);
  if (touchesPrice) {
    assertPricingOpen(booking);
    Object.assign(changes, priceFields(input, garment));
    if (input.serviceId !== undefined) {
      changes.serviceId = await resolveService(input.serviceId, transaction);
      if (changes.serviceId !== garment.serviceId) await assertPriceSet([{ itemId: garment.itemId, serviceId: changes.serviceId }], transaction);
    }
  }
  const before = { price: garment.price, discount: garment.discount, extraCharges: garment.extraCharges, serviceId: garment.serviceId };
  Object.assign(garment, changes, { updatedBy: actorId });
  await garment.save({ transaction });
  for (const [key, type] of [['price', 'price_change'], ['discount', 'discount_change'], ['extraCharges', 'charges_change']]) {
    if (changes[key] !== undefined && toPaise(before[key]) !== toPaise(changes[key])) {
      await logEvent(garment, type, { from: before[key], to: changes[key], note: text(input.reason, 255), actorId }, transaction);
    }
  }
  if (changes.serviceId !== undefined && before.serviceId !== changes.serviceId) {
    await logEvent(garment, 'service_change', { from: before.serviceId, to: changes.serviceId, actorId }, transaction);
  }
  if (touchesPrice || recounted) await markPricingOpen(booking, transaction);
  return garment;
};

/** Remove a garment before pricing is finalized; its tag number is kept in the history */
const removeGarment = async (garment, booking, actorId, reason, transaction) => {
  assertPricingOpen(booking);
  await logEvent(garment, 'removed', { from: garment.price, note: text(reason, 255), actorId }, transaction);
  await garment.destroy({ transaction });
  await markPricingOpen(booking, transaction);
};

/** Move a garment through processing (washing, dry cleaning, ironing, quality check, packing…) */
const setGarmentStatus = async (garment, booking, status, note, actorId, transaction) => {
  if (!GARMENT_STATUSES.includes(status)) throw garmentError(422, `Status must be one of: ${GARMENT_STATUSES.join(', ')}`);
  if (booking.status === 'cancelled') throw garmentError(409, 'The order is cancelled');
  if (garment.status === status) return garment;
  if (garment.status === 'delivered') throw garmentError(409, 'This garment was already delivered');
  const from = garment.status;
  garment.status = status;
  garment.updatedBy = actorId;
  await garment.save({ transaction });
  await logEvent(garment, 'status', { from, to: status, note: text(note, 255), actorId }, transaction);
  return garment;
};

/** Pieces still to expand per line (so pricing isn't finalized with garments missing) */
const unexpandedLines = async (booking, transaction) => {
  const items = await BookingItem.findAll({ where: { bookingId: booking.id }, transaction });
  const garments = await BookingGarment.findAll({ where: { bookingId: booking.id }, attributes: ['bookingItemId'], transaction });
  const done = new Map();
  for (const g of garments) if (g.bookingItemId) done.set(g.bookingItemId, (done.get(g.bookingItemId) || 0) + 1);
  return items
    .map(i => ({ name: i.name, missing: Math.max(0, (i.receivedQuantity ?? i.pickupQuantity ?? i.quantity ?? 0) - (done.get(i.id) || 0)) }))
    .filter(l => l.missing > 0);
};

/**
 * Totals of an order priced garment by garment (all in paise, worked out on the server):
 * subtotal = Σ (price − item discount + additional charges); then the order discount, delivery fee and GST
 * (store bills: the GST setting; app and pickup orders: GST included), then round-off when configured.
 */
const computeTotals = async (booking, garments, { orderDiscount } = {}, transaction) => {
  const subtotal = garments.reduce((s, g) => s + lineTotalPaise(g.price, g.discount, g.extraCharges), 0);
  const itemDiscounts = garments.reduce((s, g) => s + toPaise(g.discount), 0);
  const extras = garments.reduce((s, g) => s + toPaise(g.extraCharges), 0);
  if (orderDiscount !== undefined && orderDiscount !== null && orderDiscount !== '' && !isAmount(orderDiscount, MAX_PRICE * 10)) {
    throw garmentError(422, 'The order discount must be an amount');
  }
  const wanted = orderDiscount !== undefined && orderDiscount !== null && orderDiscount !== '' ? toPaise(orderDiscount) : toPaise(booking.discount);
  const discount = Math.min(subtotal, wanted);
  const deliveryFee = toPaise(booking.deliveryFee);
  const base = subtotal - discount + deliveryFee;
  let gst = { tax: 0, cgst: 0, sgst: 0, rate: 0 };
  let total = base;
  if (booking.orderType === 'offline') {
    const settings = await GstSettings.findOne({ transaction });
    if (settings?.isEnabled && Number(settings.gstRate) > 0) {
      const mode = settings.gstType === 'inclusive' ? 'inclusive' : 'exclusive';
      const t = gstOn(subtotal - discount, Number(settings.gstRate), mode);
      gst = { tax: t.tax, cgst: t.cgst, sgst: t.sgst, rate: Number(settings.gstRate) };
      total = (mode === 'exclusive' ? subtotal - discount + t.tax : subtotal - discount) + deliveryFee;
    }
  }
  const settings = await getEffectiveSettings(booking.locationId, transaction);
  let roundOff = 0;
  if (settings.roundOff) ({ total, roundOff } = roundToRupee(total));
  return { subtotal, itemDiscounts, extras, discount, deliveryFee, gst, roundOff, total, garments: garments.length };
};

/**
 * Finalize garment pricing: totals from the garments, payment status from the ledger (a higher total leaves a
 * balance due, a lower one a credit), then the invoice is issued, or re-issued as a new revision when it changed.
 */
const finalizePricing = async (booking, { orderDiscount } = {}, actorId, transaction) => {
  assertOpen(booking);
  if (booking.verificationStatus === 'discrepancy') throw garmentError(409, 'The pieces received differ from the pickup. A manager or admin must approve the difference before pricing is finalized.');
  const garments = await BookingGarment.findAll({ where: { bookingId: booking.id }, order: [['sequence', 'ASC']], transaction });
  if (!garments.length) throw garmentError(422, 'Add the garments before finalizing the price');
  await assertWeighed(garments.filter(g => !(toPaise(g.price) > 0)), transaction);
  const missing = await unexpandedLines(booking, transaction);
  if (missing.length) throw garmentError(422, `Some pieces aren't listed yet: ${missing.map(m => `${m.name} (${m.missing})`).join(', ')}. Use "Split into garments" first.`);

  const before = { subtotal: booking.subtotal, discount: booking.discount, total: booking.total };
  const t = await computeTotals(booking, garments, { orderDiscount }, transaction);
  booking.subtotal = fromPaise(t.subtotal);
  booking.discount = fromPaise(t.discount);
  booking.total = fromPaise(t.total);
  if (booking.orderType === 'offline') {
    booking.gstAmount = fromPaise(t.gst.tax);
    booking.cgst = fromPaise(t.gst.cgst);
    booking.sgst = fromPaise(t.gst.sgst);
    booking.gstRate = t.gst.rate;
  }
  booking.pricingStatus = 'finalized';
  booking.pricingFinalizedAt = new Date();
  await booking.save({ transaction });
  const payment = await syncBookingPayment(booking, transaction);

  await BookingEvent.create({
    bookingId: booking.id, actorId, type: 'billed', amount: booking.total, itemCount: garments.length,
    note: `Priced ${garments.length} garment${garments.length === 1 ? '' : 's'}: ₹${booking.total}${toPaise(before.total) !== t.total ? ` (was ₹${before.total})` : ''}`,
    details: { before, after: { subtotal: booking.subtotal, discount: booking.discount, total: booking.total }, balanceDue: payment.balanceDue, creditDue: payment.creditDue },
  }, { transaction });

  const invoice = await syncInvoiceAfterPricing(booking, { actorId, reason: 'Re-priced after garment verification', transaction });
  return { totals: t, payment, invoice, changed: toPaise(before.total) !== t.total, before };
};

/** Reopen finalized pricing (the issued invoice stays until pricing is finalized again) */
const reopenPricing = async (booking, reason, actorId, transaction) => {
  assertOpen(booking);
  if (booking.pricingStatus !== 'finalized') throw garmentError(409, 'Pricing is not finalized');
  const why = text(reason, 255);
  if (!why || why.length < 3) throw garmentError(422, 'Give a reason for reopening the pricing');
  booking.pricingStatus = 'pending';
  await booking.save({ transaction });
  await BookingEvent.create({ bookingId: booking.id, actorId, type: 'pricing_reopened', reason: why }, { transaction });
};

/** Record a print of these garments' tags: the first print, or a reprint (same tag, never a new garment) */
const recordTagPrint = async (garments, actorId, reason, transaction) => {
  const now = new Date();
  for (const g of garments) {
    const reprint = g.tagPrintCount > 0;
    g.tagPrintCount += 1;
    g.tagPrintedAt = now;
    await g.save({ transaction });
    await logEvent(g, reprint ? 'tag_reprinted' : 'tag_printed', { to: g.tagPrintCount, note: reprint ? text(reason, 255) : null, actorId }, transaction);
  }
};

module.exports = {
  assertWeighed, weightPrice,
  GARMENT_STATUSES, garmentError, tagNumberFor, defaultPrice, assertPriceSet, defaultPriceLookup, lockBooking, assertOpen, assertPricingOpen,
  createGarments, addGarments, expandItems, cloneGarment, updateGarment, removeGarment, setGarmentStatus,
  computeTotals, finalizePricing, reopenPricing, recordTagPrint, unexpandedLines, resolveService, priceFields,
};
