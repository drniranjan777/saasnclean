const { BookingGarment, Service } = require('../models/billing.model');
const garments = require('./garment.service');

/**
 * The cleaning steps of an order in process, set with one tap on its card: Received → Cleaning → Ironing → Packing.
 * They are optional (an order can go straight to Ready). An order with garment tags keeps the step on its garments,
 * so the card and the garments page always agree; an order without them keeps it in bookings.process_step.
 */
const PROCESS_STEPS = ['received', 'cleaning', 'ironing', 'packing'];

// How far each garment status is, on the same scale as PROCESS_STEPS (ready: past packing)
const GARMENT_RANK = { received: 0, washing: 1, dry_cleaning: 1, ironing: 2, quality_check: 3, packed: 3, ready: 4 };
const garmentStatusFor = (step, serviceCode) => ({
  received: 'received', cleaning: serviceCode === 'DRY_CLEAN' ? 'dry_cleaning' : 'washing', ironing: 'ironing', packing: 'packed',
}[step]);

/**
 * Puts an order at a step (inside the caller's transaction, with the booking locked).
 * Going on moves only the garments that are behind the step; going back moves only those past it.
 * Returns what it changed, enough to undo it: { from, to, garments: [{ id, status }] } (the earlier values).
 */
const setProcessStep = async (booking, step, actorId, transaction) => {
  const list = (await BookingGarment.findAll({ where: { bookingId: booking.id }, lock: transaction.LOCK.UPDATE, transaction }))
    .filter(g => g.status in GARMENT_RANK); // handed-over garments stay as they are
  const target = PROCESS_STEPS.indexOf(step);
  const slowest = Math.min(...list.map(g => GARMENT_RANK[g.status]));
  const goingBack = list.length > 0 && target < slowest;
  const moving = list.filter(g => (goingBack ? GARMENT_RANK[g.status] > target : GARMENT_RANK[g.status] < target));
  const before = moving.map(g => ({ id: g.id, status: g.status }));
  if (moving.length) {
    const codes = new Map((await Service.findAll({ attributes: ['id', 'code'], raw: true, transaction })).map(s => [s.id, s.code]));
    for (const g of moving) await garments.setGarmentStatus(g, booking, garmentStatusFor(step, codes.get(g.serviceId)), null, actorId, transaction);
  }
  const from = booking.processStep || null;
  booking.processStep = step;
  await booking.save({ transaction });
  return { from, to: step, garments: before };
};

/** Puts back what setProcessStep changed */
const undoProcessStep = async (booking, change, actorId, transaction) => {
  const before = new Map((change.garments || []).map(g => [g.id, g.status]));
  if (before.size) {
    const list = await BookingGarment.findAll({ where: { bookingId: booking.id, id: [...before.keys()] }, lock: transaction.LOCK.UPDATE, transaction });
    for (const g of list) await garments.setGarmentStatus(g, booking, before.get(g.id), null, actorId, transaction);
  }
  booking.processStep = change.from || null;
  await booking.save({ transaction });
};

module.exports = { PROCESS_STEPS, setProcessStep, undoProcessStep };
