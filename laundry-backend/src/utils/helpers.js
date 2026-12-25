const { sequelize } = require('../config/db');
const { ORDER_STATUS_TRANSITIONS } = require('./constants');

/**
 * Generate sequential 4-digit order number (0001, 0002, 0003...)
 * Uses the booking_order_number_seq sequence (see migrations), so concurrent
 * orders never share a number. A rolled-back order leaves a gap.
 */
const generateOrderNumber = async (transaction) => {
  const [result] = await sequelize.query(
    `SELECT nextval('booking_order_number_seq') AS next_num`,
    { type: sequelize.QueryTypes.SELECT, transaction }
  );
  return result.next_num.toString().padStart(4, '0');
};

/**
 * Whether a booking may move from one status to another (setting the same status is a no-op)
 */
const canChangeStatus = (from, to) => from === to || (ORDER_STATUS_TRANSITIONS[from] || []).includes(to);

/** ?page= and ?limit= as numbers the database takes, whatever was sent */
const paging = (query, normal = 20) => {
  const page = Math.min(Math.max(parseInt(query.page, 10) || 1, 1), 1000000);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || normal, 1), 1000);
  return { page, limit, offset: (page - 1) * limit };
};

/**
 * Cash still to collect at delivery / collection (the balance: total less what was paid), else 0. Collected for:
 * - COD orders;
 * - bulk pickups (billed after pickup) that the customer chose to pay online but hadn't paid by the time they are delivered;
 * - part-paid orders (e.g. re-priced after the clothes were checked);
 * - app card/UPI orders the store accepted or confirmed before the online payment went through (the customer
 *   can still pay in the app; until then the partner collects it at the door). Not one still pending (the
 *   customer hasn't paid and the store hasn't accepted it) or cancelled.
 * A paid order has nothing to collect.
 * The admin app mirrors this rule (laundry-admin/src/utils/orderStatus.js cashDue).
 */
const cashDue = (booking) => {
  if (booking.paymentStatus === 'paid') return 0;
  const paid = Number(booking.amountPaid || 0);
  const acceptedUnpaidOnline = booking.orderType === 'online' && ['card', 'upi'].includes(booking.paymentMethod)
    && !['pending', 'cancelled'].includes(booking.status);
  if (!(booking.paymentMethod === 'cod' || booking.bookingType === 'bulk_pickup' || paid > 0 || acceptedUnpaidOnline)) return 0;
  return Math.max(0, Math.round((Number(booking.total) - paid) * 100) / 100);
};

module.exports = { generateOrderNumber, canChangeStatus, paging, cashDue };
