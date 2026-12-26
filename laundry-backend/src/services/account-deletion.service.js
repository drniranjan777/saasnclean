const crypto = require('crypto');
const { Op, fn, col } = require('sequelize');
const { sequelize } = require('../config/db');
const User = require('../models/user.model');
const Address = require('../models/address.model');
const Review = require('../models/review.model');
const Notification = require('../models/notification.model');
const { Item } = require('../models/category.model');
const { Booking } = require('../models/booking.model');
const { CartItem, Favorite } = require('../models/cart.model');
const { Wallet } = require('../models/wallet.model');
const { UserPromoCode } = require('../models/promocode.model');
const { UserSubscription } = require('../models/subscription.model');
const BookingEvent = require('../models/booking-event.model');
const { Payment } = require('../models/billing.model');
const { currentSubscription } = require('./subscription.service');
const { paymentSummary } = require('./payment-ledger.service');
const { toPaise, fromPaise } = require('../utils/money');
const { DIGITS, normalisePhone } = require('../utils/phone');

/**
 * Deleting a customer for good: at their own request in the app (after an SMS code), or by the owner in the panel.
 *
 * Who they are is removed everywhere except on issued invoices, which stay as they were issued (tax law). Orders,
 * amounts, payments and wallet history stay without a name, so the reports don't change. The users row stays as an
 * empty shell for them (deleted_at); its number is free, so the same person can sign up again as a new customer.
 */

const DELETED_NAME = 'Deleted customer';
const FINISHED = ['delivered', 'collected', 'cancelled'];

const deletionError = (statusCode, message, details) => Object.assign(new Error(message), { statusCode, details });

/** Unique, and without digits: reports group customers by the digits of their number, and searches look for digits */
const emptyPhone = () => `x${Array.from(crypto.randomBytes(14), (b) => String.fromCharCode(97 + (b % 26))).join('')}`;

/** This customer's orders: their account's, and counter bills written with their number */
const ordersOf = async (user, transaction) => {
  const phone = normalisePhone(user.phone);
  const rows = await sequelize.query(
    `SELECT id FROM bookings WHERE user_id = :id
       OR (:phone <> '' AND user_id IS NULL AND RIGHT(regexp_replace(COALESCE(customer_phone, ''), '\\D', '', 'g'), :digits) = :phone)`,
    { replacements: { id: user.id, phone, digits: DIGITS }, type: sequelize.QueryTypes.SELECT, transaction },
  );
  return Booking.findAll({ where: { id: rows.map((r) => r.id) }, attributes: ['id', 'orderNumber', 'status', 'total', 'amountPaid', 'paymentStatus', 'addressId'], order: [['created_at', 'ASC']], transaction });
};

const statusOf = async (user, orders, transaction) => {
  const wallet = await Wallet.findOne({ where: { userId: user.id }, transaction, ...(transaction && { lock: transaction.LOCK.UPDATE }) });
  const membership = await currentSubscription(user.id, transaction);
  const owing = orders.filter((o) => ['delivered', 'collected'].includes(o.status) && ['pending', 'failed'].includes(o.paymentStatus) && paymentSummary(o).balanceDue > 0);
  const status = {
    openOrders: orders.filter((o) => !FINISHED.includes(o.status)).map((o) => o.orderNumber),
    unpaidOrders: owing.map((o) => o.orderNumber),
    amountOwed: fromPaise(owing.reduce((sum, o) => sum + toPaise(paymentSummary(o).balanceDue), 0)),
    walletBalance: wallet ? Number(wallet.balance) : 0,
    membership: membership?.plan?.name || null,
  };
  return { ...status, canDelete: !status.openOrders.length && !status.unpaidOrders.length && !(status.walletBalance > 0) };
};

const reasonOf = (s) => {
  if (s.openOrders.length) return 'An order is not finished yet. The account can be deleted once it is delivered or cancelled.';
  if (s.unpaidOrders.length) return 'An order is not paid yet. The account can be deleted once it is paid.';
  return 'There is money in the wallet. The account can be deleted once the store has refunded it.';
};

/** The customer, or an error: staff, partners and owners are removed in the panel */
const customerOnly = (user) => {
  if (!user || user.deletedAt) throw deletionError(404, 'Customer not found');
  if (user.role !== 'customer') throw deletionError(403, 'Only customer accounts can be deleted here. Staff accounts are removed in the store panel.');
  return user;
};

/** Can this account be deleted now, and if not, what is in the way? */
const check = async (userId) => {
  const user = customerOnly(await User.findByPk(userId));
  return statusOf(user, await ordersOf(user));
};

const assertDeletable = async (userId) => {
  const status = await check(userId);
  if (!status.canDelete) throw deletionError(409, reasonOf(status), status);
  return status;
};

const deleteReviews = async (userId, transaction) => {
  const items = [...new Set((await Review.findAll({ where: { userId }, attributes: ['itemId'], transaction })).map((r) => r.itemId))];
  await Review.destroy({ where: { userId }, transaction });
  for (const itemId of items) {
    const left = await Review.findOne({ where: { itemId, isVisible: true }, attributes: [[fn('AVG', col('rating')), 'avg'], [fn('COUNT', col('id')), 'count']], raw: true, transaction });
    await Item.update({ avgRating: left.avg ? Number(left.avg).toFixed(1) : 0, reviewCount: Number(left.count) || 0 }, { where: { id: itemId }, transaction });
  }
};

/** Payment messages kept from the gateway repeat the payer's email, number and card or UPI name */
const cleanGatewayMessages = async (userId, orderIds, transaction) => {
  const paid = await Payment.findAll({ where: { bookingId: orderIds, gatewayPaymentId: { [Op.ne]: null } }, attributes: ['gatewayPaymentId'], transaction });
  const marks = [userId, ...orderIds, ...paid.map((p) => p.gatewayPaymentId)];
  await sequelize.query(
    `UPDATE payment_webhook_events e
        SET payload = (((((((e.payload #- '{payload,payment,entity,email}') #- '{payload,payment,entity,contact}') #- '{payload,payment,entity,vpa}')
          #- '{payload,payment,entity,upi}') #- '{payload,payment,entity,card}') #- '{payload,payment,entity,card_id}') #- '{payload,payment,entity,customer_id}')
      WHERE EXISTS (SELECT 1 FROM unnest(ARRAY[:marks]::text[]) m WHERE position(m IN e.payload::text) > 0)`,
    { replacements: { marks }, transaction },
  );
};

/** Deletes the customer in one transaction: everything or nothing. Refuses (409) while something is open. */
const deleteCustomer = (userId, { inTransaction } = {}) => sequelize.transaction(async (transaction) => {
  const user = customerOnly(await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE }));
  const phone = normalisePhone(user.phone);
  const orders = await ordersOf(user, transaction);
  const status = await statusOf(user, orders, transaction);
  if (!status.canDelete) throw deletionError(409, reasonOf(status), status);

  const orderIds = orders.map((o) => o.id);
  const mine = { where: { userId }, transaction };
  const theirs = { where: { id: orderIds }, transaction };

  // Orders: the counter bills now belong to the empty account, so they still count as one customer's in the reports
  await Booking.update({ userId, customerName: DELETED_NAME, customerPhone: null, customerNote: null, notes: null }, theirs);
  await Booking.update({ receivedBy: DELETED_NAME }, { where: { id: orderIds, receivedBy: { [Op.ne]: null } }, transaction });
  await Booking.update({ collectedBy: DELETED_NAME }, { where: { id: orderIds, collectedBy: { [Op.ne]: null } }, transaction });
  await BookingEvent.update({ receiverName: DELETED_NAME }, { where: { bookingId: orderIds, receiverName: { [Op.ne]: null } }, transaction });

  // Bills in progress at a counter
  await sequelize.query(
    `UPDATE pos_drafts SET customer_name = NULL, customer_phone = NULL,
        bill = CASE WHEN jsonb_typeof(bill->'customer') = 'object' THEN jsonb_set(bill, '{customer}', CAST(:nobody AS jsonb)) ELSE bill END
      WHERE bill->'customer'->>'userId' = :userId
        OR (:phone <> '' AND RIGHT(regexp_replace(COALESCE(customer_phone, ''), '\\D', '', 'g'), :digits) = :phone)`,
    { replacements: { userId, phone, digits: DIGITS, nobody: JSON.stringify({ name: '', phone: '', userId: null }) }, transaction },
  );

  // An address stays, emptied, only where an order points to it (the area keeps the delivery reports right)
  const used = [...new Set((await Booking.findAll({ where: { addressId: (await Address.findAll({ ...mine, attributes: ['id'] })).map((a) => a.id) }, attributes: ['addressId'], transaction })).map((b) => b.addressId))];
  await Address.destroy({ where: { userId, id: { [Op.notIn]: used } }, transaction });
  await Address.update({ fullName: DELETED_NAME, phone: null, addressLine: 'Deleted', lat: null, lng: null, label: 'Deleted', isDefault: false }, mine);

  await CartItem.destroy(mine);
  await Favorite.destroy(mine);
  await Notification.destroy(mine);
  await UserPromoCode.destroy({ where: { userId, usedCount: 0 }, transaction });
  await deleteReviews(userId, transaction);
  const now = new Date();
  await UserSubscription.update({ status: 'cancelled', autoRenew: false, cancelledAt: now, endDate: now }, { where: { userId, endDate: { [Op.gt]: now } }, transaction });
  await cleanGatewayMessages(userId, orderIds, transaction);

  // The shell. deleted_at ends every session at once (auth.middleware, refresh-token)
  await user.update({
    name: DELETED_NAME, email: null, phone: emptyPhone(), password: null, avatar: null, deviceToken: null, otp: null, otpExpiresAt: null, otpAttempts: 0,
    isActive: false, deletedAt: now,
  }, { transaction });
  if (inTransaction) await inTransaction(transaction);
  return { deletedAt: now };
});

module.exports = { DELETED_NAME, check, assertDeletable, deleteCustomer };
