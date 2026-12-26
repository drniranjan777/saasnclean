const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize } = require('../config/db');
const PosDraft = require('../models/pos-draft.model');
const User = require('../models/user.model');
const GstSettings = require('../models/gst-settings.model');
const { Location } = require('../models/location.model');
const { Service } = require('../models/billing.model');
const { assertPriceSet, assertWeighed, weightPrice, defaultPriceLookup, recordTagPrint, tagNumberFor } = require('./garment.service');
const { getEffectiveSettings } = require('./invoice-settings.service');
const { isDay } = require('./pickup-availability.service');
const { generateOrderNumber } = require('../utils/helpers');
const { isUuid } = require('../utils/location-scope');
const { toPaise, fromPaise, isAmount, gstOn, roundToRupee } = require('../utils/money');
const { DIGITS } = require('../utils/phone');
const { byWeight } = require('../utils/weight');

/**
 * Bills in progress at the counter (pos_drafts, migration 039). A draft reserves the order number its garment tags
 * are printed with before the customer pays, and keeps the bill while it is on hold. Saving the order
 * (pos.controller createOfflineOrder) uses the number and marks the draft done.
 */
const MAX_GARMENTS = 200;
const MAX_PRICE = 100000;
const MAX_SEQUENCE = 999; // tags show 3 digits
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const PAYMENT_METHODS = ['cod', 'upi', 'card', 'wallet'];

/** code: for the billing page, which acts on a draft it can no longer use (DRAFT_DONE, DRAFT_OPEN, DRAFT_TAKEN, DRAFT_GONE) */
const draftError = (statusCode, message, code = null, extra = {}) => Object.assign(new Error(message), {
  statusCode, ...(code ? { errors: [{ code, message, ...extra }] } : {}),
});
const bad = (message) => draftError(422, message);
const goneError = (statusCode = 404) => draftError(statusCode, 'This bill is no longer on the server', 'DRAFT_GONE');
const doneError = (draft) => draftError(409, `This bill is already saved as order #${draft.orderNumber}`, 'DRAFT_DONE', { orderId: draft.bookingId, orderNumber: draft.orderNumber });

// ===== The bill: checked and rebuilt field by field, so only known fields with valid values are stored =====

const blank = (v) => v === undefined || v === null || v === '';
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Trimmed text ('' when there is none). NUL and half an emoji (a cut surrogate pair) can't be stored as JSON. */
const textInput = (value, max, what, { lines = false } = {}) => {
  if (blank(value)) return '';
  if (typeof value !== 'string') throw bad(`${what} must be text`);
  const clean = value.replace(/\u0000|\p{Surrogate}/gu, '').trim();
  const out = lines ? clean : clean.replace(/\s+/g, ' ');
  if (out.length > max) throw bad(`${what} can be at most ${max} characters`);
  return out;
};

/** One garment of a bill or an order, without its sequence */
const garmentInput = (g, position) => {
  if (!isObject(g)) throw bad(`Garment ${position} is not valid`);
  const name = textInput(g.name, 120, `The name of garment ${position}`);
  if (!name) throw bad(`Enter the name of garment ${position}`);
  if (!blank(g.itemId) && !isUuid(g.itemId)) throw bad(`${name}: the item is not valid`);
  if (!blank(g.serviceId) && !isUuid(g.serviceId)) throw bad(`${name}: choose an active service`);
  const weighed = byWeight(g, name, bad, MAX_PRICE); // { kg, kgRate, price }: its price is worked out here
  const price = weighed ? weighed.price : g.price;
  if (!isAmount(price, MAX_PRICE)) throw bad(`${name}: the price must be from 0 to ${MAX_PRICE}`);
  const discount = blank(g.discount) ? 0 : g.discount;
  if (!isAmount(discount, MAX_PRICE) || toPaise(discount) > toPaise(price)) throw bad(`${name}: the discount can't be more than the price`);
  return {
    itemId: g.itemId || null,
    name,
    serviceId: g.serviceId || null,
    price: fromPaise(toPaise(price)),
    ...(weighed && { kg: weighed.kg, kgRate: weighed.kgRate, ...(weighed.pieces && { pieces: weighed.pieces }) }),
    discount: fromPaise(toPaise(discount)),
    color: textInput(g.color, 60, `${name}: the colour`),
    size: textInput(g.size, 30, `${name}: the size`),
    remarks: textInput(g.remarks, 255, `${name}: the note`),
  };
};

/** A tag number within the order. taken: the ones used so far */
const sequenceInput = (value, name, taken) => {
  if (!Number.isInteger(value) || value < 1 || value > MAX_SEQUENCE) throw bad(`${name}: the tag number must be from 1 to ${MAX_SEQUENCE}`);
  if (taken.has(value)) throw bad(`${name}: tag number ${value} is used twice on this bill`);
  taken.add(value);
  return value;
};

/** The bill as it is stored (and given back). Throws 422 with a plain message for a bad value. */
const cleanBill = (input) => {
  if (!isObject(input)) throw bad('Send the bill');
  const list = input.garments ?? [];
  if (!Array.isArray(list)) throw bad('The garments must be a list');
  if (list.length > MAX_GARMENTS) throw bad(`A bill can have at most ${MAX_GARMENTS} garments`);
  for (const [key, what] of [['customer', 'customer'], ['discount', 'discount'], ['payment', 'payment'], ['ready', 'due date']]) {
    if (!blank(input[key]) && !isObject(input[key])) throw bad(`The ${what} is not valid`);
  }
  const taken = new Set();
  const garments = list.map((g, i) => {
    const garment = garmentInput(g, i + 1);
    // priceEdited: set by hand, so the page doesn't change it with the service
    return { seq: sequenceInput(g.seq, garment.name, taken), ...garment, ...(g.priceEdited === true ? { priceEdited: true } : {}) };
  });

  const customer = input.customer || {};
  const phone = blank(customer.phone) ? '' : String(customer.phone).replace(/[\s-]/g, '');
  if (!/^\d*$/.test(phone) || phone.length > DIGITS) throw bad(`The customer's phone can have at most ${DIGITS} digits`);
  if (!blank(customer.userId) && !isUuid(customer.userId)) throw bad('The customer is not valid');

  const discount = input.discount || {};
  const type = blank(discount.type) ? 'amount' : discount.type;
  if (!['amount', 'percent'].includes(type)) throw bad('The discount must be an amount or a percentage');
  const value = blank(discount.value) ? 0 : discount.value;
  if (!isAmount(value, type === 'percent' ? 100 : 1000000)) throw bad(type === 'percent' ? 'The discount must be from 0 to 100%' : 'Discount must be an amount');

  const payment = input.payment || {};
  const method = blank(payment.method) ? 'cod' : payment.method;
  if (!PAYMENT_METHODS.includes(method)) throw bad('Choose cash, UPI, card or pay later');
  const advance = blank(payment.advance) ? 0 : payment.advance;
  if (!isAmount(advance, 1000000)) throw bad('The advance must be an amount');

  const { date, time } = dueInput(input.ready?.date, input.ready?.date ? input.ready.time : null);
  if (!blank(input.serviceId) && !isUuid(input.serviceId)) throw bad('Choose an active service');

  return {
    garments,
    customer: { name: textInput(customer.name, 120, 'The customer\'s name'), phone, userId: customer.userId || null },
    note: textInput(input.note, 500, 'The note', { lines: true }),
    discount: { type, value: fromPaise(toPaise(value)) },
    payment: { method, detail: textInput(payment.detail, 120, 'The payment reference'), advance: fromPaise(toPaise(advance)) },
    ready: { date, time },
    serviceId: input.serviceId || null,
  };
};

/** Due date and time, checked like the order card's (order-workflow.controller reschedule). null = none. */
const dueInput = (date, time) => {
  if (!blank(date) && !isDay(date)) throw bad('Enter the due date as YYYY-MM-DD');
  if (!blank(time) && !(typeof time === 'string' && HHMM.test(time))) throw bad('Enter the due time as HH:MM (24-hour)');
  if (!blank(time) && blank(date)) throw bad('Set a due date for the due time');
  return { date: date || null, time: time || null };
};

/**
 * Totals of a counter bill in paise: the order discount (never more than the subtotal), GST by the GST setting
 * (exclusive: added on top, inclusive: inside the total), then round-off when the store rounds its bills.
 */
const billTotals = ({ subtotalP, discountP }, gst, roundOff) => {
  const discount = Math.min(subtotalP, discountP);
  const net = subtotalP - discount;
  const rate = gst?.isEnabled ? Number(gst.gstRate) || 0 : 0;
  const mode = gst?.gstType === 'inclusive' ? 'inclusive' : 'exclusive';
  const tax = gstOn(net, rate, mode);
  const exact = mode === 'exclusive' ? net + tax.tax : net;
  return { subtotal: subtotalP, discount, rate, mode, tax, total: roundOff ? roundToRupee(exact).total : exact };
};

/** A draft's total in rupees, as the order would be billed now (shown in the list of bills on hold) */
const draftTotal = async (bill, locationId, transaction) => {
  if (!bill.garments.length) return 0;
  const gst = await GstSettings.findOne({ transaction });
  const settings = await getEffectiveSettings(locationId, transaction);
  const subtotalP = bill.garments.reduce((s, g) => s + toPaise(g.price) - toPaise(g.discount), 0);
  const { type, value } = bill.discount;
  const discountP = type === 'percent' ? Math.round((subtotalP * value) / 100) : toPaise(value);
  return fromPaise(billTotals({ subtotalP, discountP }, gst, settings.roundOff).total);
};

// ===== Garments of an order (create-order with `garments`) =====

/** The flat garment list of an order: each checked, each with its sequence (as given, else 1, 2, 3…) */
const orderGarments = (list) => {
  if (!list.length || list.length > MAX_GARMENTS) throw bad(`Add 1 to ${MAX_GARMENTS} garments`);
  const taken = new Set();
  const garments = list.map((g, i) => {
    const garment = garmentInput(g, i + 1);
    return { ...garment, sequence: blank(g.sequence) ? null : sequenceInput(g.sequence, garment.name, taken) };
  });
  let last = Math.max(0, ...taken);
  for (const g of garments) if (g.sequence === null) { last += 1; g.sequence = last; }
  if (last > MAX_SEQUENCE) throw bad(`Tag numbers can go up to ${MAX_SEQUENCE}`);
  return garments;
};

/**
 * Those garments as order lines: the same item, name, service, size, colour, price and discount make one line with a
 * quantity, so quantity × price still holds; clothes billed by weight always make a line of their own. Each garment keeps its place (at), sequence and note, and gets the
 * catalogue / store / service price next to its own, so a changed price shows later.
 */
const orderLines = async (garments, { locationId, defaultService }, transaction) => {
  const distinct = (values) => [...new Set(values.filter(Boolean))];
  const wanted = distinct(garments.map(g => g.serviceId));
  const active = new Set((wanted.length ? await Service.findAll({ where: { id: wanted, isActive: true }, attributes: ['id'], transaction }) : []).map(s => s.id));
  const inactive = garments.find(g => g.serviceId && !active.has(g.serviceId));
  if (inactive) throw bad(`${inactive.name}: choose an active service`);
  await assertPriceSet(garments.map(g => ({ itemId: g.itemId, serviceId: g.serviceId || defaultService })), transaction);
  await assertWeighed(garments, transaction);
  const prices = await defaultPriceLookup({
    itemIds: distinct(garments.map(g => g.itemId)), serviceIds: distinct([...wanted, defaultService]), locationId,
  }, transaction);

  const lines = new Map();
  garments.forEach((g, at) => {
    const serviceId = g.serviceId || defaultService;
    // An item deleted while the bill was on hold is billed like a custom one: its name and price are on the bill
    const itemId = g.itemId && prices.has(g.itemId) ? g.itemId : null;
    const unitP = toPaise(g.price) - toPaise(g.discount);
    const key = JSON.stringify([itemId, g.name, serviceId, g.size, g.color, toPaise(g.price), toPaise(g.discount), g.kg ? at : null]);
    if (!lines.has(key)) {
      lines.set(key, { itemId, name: g.name, serviceId, size: g.size || null, color: null, garmentColor: g.color || null, price: fromPaise(unitP), unitP, kg: g.kg ?? null, kgRate: g.kgRate ?? null, pieces: g.pieces ?? null, garments: [] });
    }
    lines.get(key).garments.push({ ...g, itemId, serviceId, at, defaultPrice: weightPrice(prices.price(itemId, serviceId), g.kg) });
  });
  return [...lines.values()].map(({ unitP, ...line }) => ({
    ...line,
    quantity: line.garments.length,
    lineTotal: fromPaise(unitP * line.garments.length),
    itemNote: [...new Set(line.garments.map(g => g.remarks).filter(Boolean))].join('; ') || null,
  }));
};

// ===== Drafts =====

const EDITOR = { model: User, as: 'editor', attributes: ['id', 'name'] };
const STORE = { model: Location, as: 'location', attributes: ['id', 'name', 'code'] };
const person = (user) => (user ? { id: user.id, name: user.name } : null);
const store = (location) => (location ? { id: location.id, name: location.name, code: location.code } : null);

const listView = (draft, printedCount) => ({
  id: draft.id,
  orderNumber: draft.orderNumber,
  status: draft.status,
  customerName: draft.customerName,
  customerPhone: draft.customerPhone,
  garmentCount: draft.garmentCount,
  total: Number(draft.total),
  printedCount,
  heldAt: draft.heldAt,
  updatedAt: draft.get('updated_at'),
  updatedBy: person(draft.editor),
  location: store(draft.location),
});

/** A draft with its bill. printedTags also lists printed numbers whose garment was taken off: never give them again. */
const draftView = async (id) => {
  const draft = await PosDraft.findByPk(id, { include: [STORE, EDITOR] });
  if (!draft) throw goneError();
  const printed = new Set(draft.printedTags);
  const printedCount = (draft.bill.garments || []).filter(g => printed.has(g.seq)).length;
  return { ...listView(draft, printedCount), createdAt: draft.get('created_at'), printedTags: draft.printedTags, bill: draft.bill };
};

/** "Bill #1048 is open on another screen (Priya)". DRAFT_OPEN: it can be taken over; DRAFT_TAKEN: it was, from this screen */
const openError = async (draft, code, transaction) => {
  const editor = draft.updatedBy ? await User.findByPk(draft.updatedBy, { attributes: ['id', 'name'], transaction }) : null;
  return draftError(409, `Bill #${draft.orderNumber} is open on another screen${editor?.name ? ` (${editor.name})` : ''}`, code, { updatedBy: person(editor), updatedAt: draft.get('updated_at') });
};

/**
 * Two screens changing one bill would print the same tag number for two garments. The page sends the holder it got
 * with the bill; once another screen has taken the bill over, that one is out of date.
 */
const checkHolder = async (draft, holder, transaction) => {
  if (!blank(holder) && draft.holder !== holder) throw await openError(draft, 'DRAFT_TAKEN', transaction);
};

/** Lock a draft that can still change. Missing, or of a store this user can't reach: 404; already saved or taken over: 409. */
const lockDraft = async (id, canAccess, transaction, holder = null) => {
  const draft = isUuid(id) ? await PosDraft.findByPk(id, { lock: transaction.LOCK.UPDATE, transaction }) : null;
  if (!draft || !canAccess(draft.locationId)) throw goneError();
  if (draft.status === 'done') throw doneError(draft);
  await checkHolder(draft, holder, transaction);
  return draft;
};

const putBill = async (draft, input, actorId, transaction) => {
  const bill = cleanBill(input);
  Object.assign(draft, {
    bill,
    customerName: bill.customer.name || null,
    customerPhone: bill.customer.phone || null,
    garmentCount: bill.garments.length,
    total: await draftTotal(bill, draft.locationId, transaction),
    updatedBy: actorId,
  });
};

/**
 * Clear a store's leftovers: empty drafts of yesterday and before (a page closed with nothing on the bill) and
 * drafts saved as orders over a month ago (not those that keep printed numbers from being used again). Rows in use are skipped, and a failure never stops the new bill.
 */
const tidy = async (locationId) => {
  try {
    await sequelize.query(`DELETE FROM pos_drafts WHERE id IN (
      SELECT id FROM pos_drafts
      WHERE location_id = :locationId
        AND ((status = 'open' AND garment_count = 0 AND updated_at < NOW() - INTERVAL '1 day')
          OR (status = 'done' AND printed_tags = '[]' AND updated_at < NOW() - INTERVAL '30 days'))
      FOR UPDATE SKIP LOCKED)`, { replacements: { locationId } });
  } catch (error) { /* tried again with the next bill */ }
};

/** Reserve an order number for a new bill at an active store. Returns the draft with its holder (see checkHolder). */
const createDraft = async ({ locationId, actorId }) => {
  const location = locationId ? await Location.findOne({ where: { id: locationId, isActive: true }, attributes: ['id'] }) : null;
  if (!location) throw bad('Choose an active store location for this bill');
  const draft = await PosDraft.create({
    locationId: location.id, orderNumber: await generateOrderNumber(), bill: cleanBill({}), holder: crypto.randomUUID(), createdBy: actorId, updatedBy: actorId,
  });
  await tidy(location.id);
  return { ...await draftView(draft.id), holder: draft.holder };
};

/** Bills with garments that aren't saved as orders yet, newest first. locationId null = every store (the owner). */
const listDrafts = async (locationId) => {
  const rows = await PosDraft.findAll({
    where: { status: ['open', 'held'], garmentCount: { [Op.gt]: 0 }, ...(locationId ? { locationId } : {}) },
    attributes: {
      exclude: ['bill', 'printedTags'],
      include: [[sequelize.literal(`(SELECT COUNT(*) FROM jsonb_array_elements("PosDraft"."bill"->'garments') g WHERE "PosDraft"."printed_tags" @> (g->'seq'))`), 'printedCount']],
    },
    include: [STORE, EDITOR],
    order: [['updated_at', 'DESC']],
    limit: 100,
  });
  return rows.map(d => listView(d, Number(d.get('printedCount'))));
};

/** Save the bill; hold: true also parks it for any counter of the store */
const saveDraft = async ({ id, canAccess, holder, bill, hold, actorId }) => {
  await sequelize.transaction(async (t) => {
    const draft = await lockDraft(id, canAccess, t, holder);
    if (draft.status === 'held' && !hold) return; // a quiet save that arrives after the bill went on hold: an older bill
    await putBill(draft, bill, actorId, t);
    if (hold) {
      if (!draft.garmentCount) throw bad('Add a garment before putting the bill on hold');
      draft.status = 'held';
      draft.heldAt = new Date();
    }
    await draft.save({ transaction: t });
  });
  return draftView(id);
};

/**
 * Take a bill off hold. The row lock lets only one counter have it; one that is open on another screen is only
 * handed over when asked for (takeOver). Returns the draft with its new holder.
 */
const resumeDraft = async ({ id, canAccess, takeOver, actorId }) => {
  const holder = crypto.randomUUID();
  await sequelize.transaction(async (t) => {
    const draft = await lockDraft(id, canAccess, t);
    if (draft.status === 'open' && !takeOver) throw await openError(draft, 'DRAFT_OPEN', t);
    draft.status = 'open';
    draft.holder = holder;
    draft.heldAt = null;
    draft.updatedBy = actorId;
    await draft.save({ transaction: t });
  });
  return { ...await draftView(id), holder };
};

/** Delete a held bill, or the one this screen has (holder). One open on another screen stays: someone works on it. */
const deleteDraft = async ({ id, canAccess, holder }) => sequelize.transaction(async (t) => {
  const draft = await lockDraft(id, canAccess, t, holder);
  if (draft.status === 'open' && draft.holder !== holder) throw await openError(draft, 'DRAFT_OPEN', t);
  await draft.destroy({ transaction: t });
  return { id: draft.id, orderNumber: draft.orderNumber };
});

/**
 * Save the bill and note these tags as printed (all of them when no sequences are given).
 * Returns { draft, sequences, reprints }.
 */
const printDraftTags = async ({ id, canAccess, holder, bill, sequences, actorId }) => {
  const result = await sequelize.transaction(async (t) => {
    const draft = await lockDraft(id, canAccess, t, holder);
    await putBill(draft, bill, actorId, t);
    const onBill = draft.bill.garments.map(g => g.seq);
    if (!onBill.length) throw bad('There are no garments to print');
    if (!blank(sequences) && !Array.isArray(sequences)) throw bad('The tag numbers must be a list');
    const wanted = sequences?.length ? [...new Set(sequences)] : onBill;
    const unknown = wanted.find(s => !onBill.includes(s));
    if (unknown !== undefined) throw bad('One of these tags is not on the bill');
    const before = new Set(draft.printedTags);
    draft.printedTags = [...new Set([...before, ...wanted])].sort((a, b) => a - b);
    // The text on the labels, kept from the first print on
    const location = await Location.findByPk(draft.locationId, { attributes: ['code'], transaction: t });
    const { tag } = await getEffectiveSettings(draft.locationId, t);
    draft.tagNumbers = { ...Object.fromEntries(wanted.map(s => [s, tagNumberFor(tag, location?.code, draft.orderNumber, s)])), ...draft.tagNumbers };
    await draft.save({ transaction: t });
    return { sequences: wanted, reprints: wanted.filter(s => before.has(s)).length };
  });
  return { ...result, draft: await draftView(id) };
};

// ===== Saving the order =====

/** The same submit sent again found its first order, which was saved without this draft: the bill is not open any more */
const dropSpare = ({ id, locationId, holder }, transaction) => (isUuid(id)
  ? PosDraft.destroy({ where: { id, locationId, status: { [Op.ne]: 'done' }, ...(blank(holder) ? {} : { holder }) }, transaction })
  : 0);

/** Lock the draft an order is saved from, whatever its status (the caller answers for a done one) */
const lockDraftForOrder = async ({ id, locationId, holder }, transaction) => {
  const draft = isUuid(id) ? await PosDraft.findOne({ where: { id, locationId }, lock: transaction.LOCK.UPDATE, transaction }) : null;
  if (!draft) throw goneError(409);
  if (draft.status !== 'done') await checkHolder(draft, holder, transaction);
  return draft;
};

/**
 * The order is made: record the tags printed before payment on its garments, and close the draft. The bill and the
 * customer are on the order now, so the draft keeps neither.
 */
const finishDraft = async (draft, booking, garments, actorId, transaction) => {
  const printed = new Set(draft.printedTags);
  const tagged = garments.filter(g => printed.has(g.sequence));
  if (tagged.length) await recordTagPrint(tagged, actorId, null, transaction);
  if (tagged.length && tagged.length === garments.length) {
    booking.barcodePrinted = true;
    await booking.save({ transaction });
  }
  await draft.update({
    status: 'done', bookingId: booking.id, bill: {}, tagNumbers: {}, printedTags: draft.printedTags.filter(s => !garments.some(g => g.sequence === s)), customerName: null, customerPhone: null, heldAt: null, updatedBy: actorId,
  }, { transaction });
};

module.exports = {
  draftError, doneError, cleanBill, dueInput, billTotals, orderGarments, orderLines,
  createDraft, listDrafts, saveDraft, resumeDraft, deleteDraft, printDraftTags, dropSpare, lockDraftForOrder, finishDraft,
};
