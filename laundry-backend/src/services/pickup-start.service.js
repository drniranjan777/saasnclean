const BookingEvent = require('../models/booking-event.model');

/**
 * "Out for pickup": the pickup boy has left to collect an app order. It is a time on the order (pickupStartedAt) and
 * not a status of its own, so apps already installed keep understanding every status they get.
 * Called with the booking locked, inside the caller's transaction. Returns { event } (null when he had already left)
 * or { error: [code, message] }.
 */
const startPickup = async (booking, actorId, transaction) => {
  if (booking.orderType !== 'online' || booking.status !== 'pickup_scheduled') return { error: [409, 'Only an accepted order can go out for pickup'] };
  if (!booking.driverId) return { error: [409, 'Assign a pickup boy first'] };
  if (booking.pickupStartedAt) return { event: null };
  booking.pickupStartedAt = new Date();
  await booking.save({ transaction });
  return { event: await BookingEvent.create({ bookingId: booking.id, actorId, partnerId: booking.driverId, type: 'pickup_started' }, { transaction }) };
};

module.exports = { startPickup };
