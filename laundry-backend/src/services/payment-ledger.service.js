const { Op } = require('sequelize');
const { Payment } = require('../models/billing.model');
const { toPaise, fromPaise } = require('../utils/money');

// razorpay: paid online through Razorpay. online: through another gateway (Stripe, PayPal, PayTabs, Telr), named in source.
const METHODS = ['cash', 'upi', 'card', 'wallet', 'razorpay', 'online', 'bank'];

const ledgerError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** Ledger method for a booking's payment method ('cod' is cash) */
const methodFor = (paymentMethod) => (paymentMethod === 'cod' || !paymentMethod ? 'cash' : (METHODS.includes(paymentMethod) ? paymentMethod : 'cash'));

/** Captured payments minus refunds for a booking, in paise */
const capturedPaise = async (bookingId, transaction) => {
  const rows = await Payment.findAll({ where: { bookingId, status: 'captured' }, attributes: ['kind', 'amount'], transaction });
  return rows.reduce((sum, r) => sum + (r.kind === 'refund' ? -toPaise(r.amount) : toPaise(r.amount)), 0);
};

/**
 * Payment position of an order. paymentState: unpaid | partially_paid | paid | overpaid | refunded.
 * (The stored payment_status enum is unchanged for older apps: 'paid' only when the balance is fully covered.)
 */
const paymentSummary = (booking) => {
  const total = toPaise(booking.total);
  const paid = toPaise(booking.amountPaid);
  const balance = total - paid;
  let paymentState = 'unpaid';
  // Refunded: the ledger shows nothing kept (a gateway refund), or the order is covered but its money went back
  // another way (a cancelled prepaid order is refunded to the wallet without a ledger refund row)
  if (booking.paymentStatus === 'refunded' && (paid <= 0 || balance <= 0)) paymentState = 'refunded';
  else if (paid > 0 && balance > 0) paymentState = 'partially_paid';
  else if (paid > 0 && balance < 0) paymentState = 'overpaid';
  else if (total > 0 && balance <= 0) paymentState = 'paid';
  return {
    total: fromPaise(total),
    amountPaid: fromPaise(paid),
    balanceDue: fromPaise(Math.max(0, balance)),
    creditDue: fromPaise(Math.max(0, -balance)),
    paymentState,
  };
};

/**
 * Recompute booking.amountPaid from the ledger and set paymentStatus: 'paid' when the captured amount covers the
 * total, back to 'pending' when a re-priced order now has a balance. Refunded / failed are left as they are.
 * The caller holds the booking row lock and saves nothing else concurrently.
 */
const syncBookingPayment = async (booking, transaction) => {
  const paid = await capturedPaise(booking.id, transaction);
  booking.amountPaid = fromPaise(paid);
  const total = toPaise(booking.total);
  if (total > 0 && paid >= total) booking.paymentStatus = 'paid';
  else if (booking.paymentStatus === 'paid' && paid < total) booking.paymentStatus = 'pending';
  await booking.save({ transaction });
  return paymentSummary(booking);
};

/**
 * Record a payment (or refund) for a booking inside the caller's transaction and keep the booking in step.
 * A gateway payment id is recorded once: a repeat (checkout verify + webhook, or a retry) returns the existing
 * row with duplicate: true and changes nothing.
 */
const recordPayment = async (booking, {
  amount, method, source, kind = 'payment', status = 'captured', reference = null, gatewayOrderId = null, gatewayPaymentId = null, collectedBy = null, note = null,
}, transaction) => {
  const paise = toPaise(amount);
  if (!(paise > 0)) throw ledgerError(422, 'Amount must be more than zero');
  if (!METHODS.includes(method)) throw ledgerError(422, `Payment method must be one of: ${METHODS.join(', ')}`);

  if (gatewayPaymentId) {
    const existing = await Payment.findOne({ where: { gatewayPaymentId, kind }, transaction });
    if (existing) return { payment: existing, duplicate: true, summary: paymentSummary(booking) };
  }

  const payment = await Payment.create({
    bookingId: booking.id, kind, amount: fromPaise(paise), method, source, status,
    reference: reference ? String(reference).slice(0, 120) : null,
    gatewayOrderId, gatewayPaymentId, collectedBy, note: note ? String(note).slice(0, 500) : null,
  }, { transaction });
  const summary = status === 'captured' ? await syncBookingPayment(booking, transaction) : paymentSummary(booking);
  return { payment, duplicate: false, summary };
};

/** Ledger rows for a booking, oldest first */
const paymentHistory = (bookingId, transaction) => Payment.findAll({
  where: { bookingId, status: { [Op.ne]: 'void' } },
  order: [['created_at', 'ASC']],
  transaction,
});

module.exports = { METHODS, methodFor, paymentSummary, syncBookingPayment, recordPayment, paymentHistory, capturedPaise };
