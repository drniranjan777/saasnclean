const { Op, fn, col } = require('sequelize');
const { Service, BookingGarment } = require('../models/billing.model');
const ServiceablePincode = require('../models/serviceable-pincode.model');
const BookingEvent = require('../models/booking-event.model');
const { paymentSummary } = require('./payment-ledger.service');

/**
 * Extra fields for the staff order cards (Orders board), worked out for a whole page of orders with a fixed number
 * of queries (never one per order):
 * - services: the distinct services of the order's items ({ id, name, code, icon }, by the service's sort order).
 *   An item without a service is the default service (Wash & Iron). [] when the order has no items yet.
 * - items[].serviceName: the line's service, null for the default one.
 * - area: the area of the address pincode (serviceable_pincodes.area), or null (offline orders have no address).
 * - processStage: for in_process orders, how far the garments are: cleaning | ironing | packing | done | received;
 *   without garments the step set on the card (bookings.process_step), or null (and for every other status).
 * - readySince: for orders waiting at the store (ready, ready_for_pickup), when they were last marked ready, or null
 *   when that isn't in the history.
 * - balanceDue / paymentState: what is still to pay (see payment-ledger.service paymentSummary).
 */

const GARMENT_STAGE = [
  // the first rule a garment count matches wins
  { stage: 'cleaning', statuses: ['washing', 'dry_cleaning'] },
  { stage: 'ironing', statuses: ['ironing'] },
  { stage: 'packing', statuses: ['quality_check', 'packed'] },
];
const FINISHED = ['ready', 'delivered'];

/** processStage from { status: count } of one order's garments */
const stageFromCounts = (counts) => {
  const statuses = Object.keys(counts || {}).filter(s => counts[s] > 0);
  if (!statuses.length) return null;
  for (const rule of GARMENT_STAGE) if (rule.statuses.some(s => statuses.includes(s))) return rule.stage;
  return statuses.every(s => FINISHED.includes(s)) ? 'done' : 'received';
};

/** Services in sort order, and the default one (items without a service) */
const loadServices = async () => {
  const rows = await Service.findAll({ attributes: ['id', 'name', 'code', 'icon', 'isDefault', 'sortOrder'], order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
  return { byId: new Map(rows.map((s, i) => [s.id, { s, rank: i }])), fallback: rows.find(s => s.isDefault) || null };
};

const servicesOf = (items, services) => {
  const seen = new Map();
  for (const item of items || []) {
    const id = item.serviceId || services.fallback?.id;
    const hit = id && services.byId.get(id);
    if (hit && !seen.has(id)) seen.set(id, hit);
  }
  return [...seen.values()].sort((a, b) => a.rank - b.rank).map(({ s }) => ({ id: s.id, name: s.name, code: s.code, icon: s.icon }));
};

/** Order lines with serviceName where it isn't the default service: two lines of the same item are told apart by it */
const nameServices = (items, services) => (items || []).map((item) => {
  const s = item.serviceId && services.byId.get(item.serviceId)?.s;
  return { ...(item.toJSON ? item.toJSON() : item), serviceName: s && !s.isDefault ? s.name : null };
});

/** The same for one order */
const namedItems = async (items) => nameServices(items, await loadServices());

/** pincode → area for the page's addresses */
const loadAreas = async (pincodes) => {
  const unique = [...new Set(pincodes.filter(Boolean).map(String))];
  if (!unique.length) return new Map();
  const rows = await ServiceablePincode.findAll({ where: { pincode: unique }, attributes: ['pincode', 'area'], raw: true });
  return new Map(rows.map(r => [r.pincode, r.area || null]));
};

/** bookingId → { garmentStatus: count } for the page's in_process orders (one grouped query) */
const loadGarmentCounts = async (bookingIds) => {
  const counts = new Map();
  if (!bookingIds.length) return counts;
  const rows = await BookingGarment.findAll({
    where: { bookingId: { [Op.in]: bookingIds } },
    attributes: ['bookingId', 'status', [fn('COUNT', col('id')), 'n']],
    group: [col('booking_id'), col('status')],
    raw: true,
  });
  for (const r of rows) {
    const c = counts.get(r.bookingId) || {};
    c[r.status] = Number(r.n);
    counts.set(r.bookingId, c);
  }
  return counts;
};

/** bookingId → when it was last marked ready, for the page's orders waiting at the store (one grouped query) */
const loadReadySince = async (bookingIds) => {
  if (!bookingIds.length) return new Map();
  const rows = await BookingEvent.findAll({
    where: { bookingId: { [Op.in]: bookingIds }, type: 'status', fromStatus: 'in_process', toStatus: 'ready' },
    attributes: ['bookingId', [fn('MAX', col('created_at')), 'at']],
    group: [col('booking_id')],
    raw: true,
  });
  return new Map(rows.map(r => [r.bookingId, r.at]));
};

/**
 * Plain card rows for a page of bookings (model instances or plain objects with items, address and timeSlot).
 * Returns new objects with the extra fields added; the existing fields are kept.
 */
const orderCardExtras = async (bookings) => {
  const plain = bookings.map(b => (typeof b.toJSON === 'function' ? b.toJSON() : b));
  if (!plain.length) return plain;
  const [services, areas, garments, ready] = await Promise.all([
    loadServices(),
    loadAreas(plain.map(b => b.address?.pincode)),
    loadGarmentCounts(plain.filter(b => b.status === 'in_process').map(b => b.id)),
    loadReadySince(plain.filter(b => ['ready', 'ready_for_pickup'].includes(b.status)).map(b => b.id)),
  ]);
  return plain.map((b) => {
    const pay = paymentSummary(b);
    return {
      ...b,
      ...(b.items ? { items: nameServices(b.items, services) } : {}),
      services: servicesOf(b.items, services),
      area: (b.address?.pincode && areas.get(String(b.address.pincode))) || null,
      processStage: b.status === 'in_process' ? (stageFromCounts(garments.get(b.id)) || b.processStep || null) : null,
      readySince: ready.get(b.id) || null,
      balanceDue: pay.balanceDue,
      paymentState: pay.paymentState,
    };
  });
};

/**
 * One order as a staff list row (the same includes and fields as GET /bookings for staff), e.g. to answer an edit
 * made from the order card. null when it doesn't exist.
 */
const loadStaffCard = async (bookingId) => {
  // Required here, not at the top: the booking models and the event controller load this file's neighbours
  const { Booking, BookingItem, TimeSlot } = require('../models/booking.model');
  const { Location } = require('../models/location.model');
  const User = require('../models/user.model');
  const Address = require('../models/address.model');
  const { failureSummaries } = require('../controllers/booking-event.controller');
  const booking = await Booking.findByPk(bookingId, {
    include: [
      { model: BookingItem, as: 'items', separate: true },
      { model: TimeSlot, as: 'timeSlot', attributes: ['label', 'startTime', 'endTime'] },
      { model: Location, as: 'location', attributes: ['id', 'name', 'code'] },
      { model: User, as: 'driver', attributes: ['id', 'name', 'phone'] },
      { model: Address, as: 'address', attributes: ['addressLine', 'city', 'pincode', 'label'] },
    ],
  });
  if (!booking) return null;
  const [[card], summaries] = await Promise.all([orderCardExtras([booking]), failureSummaries([booking.id])]);
  return { ...card, failedAttempts: 0, lastFailure: null, ...summaries.get(booking.id) };
};

module.exports = { namedItems, orderCardExtras, stageFromCounts, loadStaffCard };
