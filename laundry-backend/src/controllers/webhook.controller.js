const crypto = require('crypto');
const { sequelize } = require('../config/db');
const { Booking } = require('../models/booking.model');
const BookingEvent = require('../models/booking-event.model');
const { PaymentWebhookEvent, Payment } = require('../models/billing.model');
const paymentConfig = require('../config/payment');
const paymentService = require('../services/payment.service');
const ledger = require('../services/payment-ledger.service');
const { issueInvoice, invoiceBlocker } = require('../services/invoice.service');
const { markPromoUsed } = require('./promocode.controller');
const logger = require('../utils/logger');

/**
 * Razorpay webhooks (POST /api/v1/payments/razorpay/webhook, raw body).
 * - The signature is checked on the raw bytes with the webhook secret; anything else is rejected.
 * - Each event id is stored once: a repeat of a processed event is acknowledged without doing anything.
 * - Payments are recorded by Razorpay payment id, shared with the checkout verify endpoint, so the app's verify
 *   call and the webhook never count the same payment twice, whichever arrives first.
 * - Only order payments (notes.purpose = 'booking') are applied; wallet top-ups and plans keep their own flow.
 */
const validSignature = (raw, signature, secret) => {
  if (!secret || !signature || !Buffer.isBuffer(raw)) return false;
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(raw).digest('hex'));
  const given = Buffer.from(String(signature));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
};

/** Apply a captured payment to its order. Returns 'processed' or 'ignored'. */
const applyCapture = async (payment, orderNotes) => {
  if (orderNotes?.purpose !== 'booking' || !orderNotes?.bookingId) return { status: 'ignored', note: 'Not an order payment' };
  let issue = null;
  const result = await sequelize.transaction(async (t) => {
    const booking = await Booking.findByPk(orderNotes.bookingId, { lock: t.LOCK.UPDATE, transaction: t });
    if (!booking) return { status: 'ignored', note: 'Order not found' };
    const recorded = await ledger.recordPayment(booking, {
      amount: payment.amount / 100, method: 'razorpay', source: 'webhook', reference: payment.method || null,
      gatewayOrderId: payment.order_id, gatewayPaymentId: payment.id, note: 'Razorpay webhook',
    }, t);
    if (recorded.duplicate) return { status: 'processed', note: 'Already recorded' };
    if (booking.status === 'cancelled') {
      await BookingEvent.create({ bookingId: booking.id, type: 'payment', amount: payment.amount / 100, note: `Razorpay ${payment.id} captured for a cancelled order; refund it` }, { transaction: t });
      return { status: 'processed', note: 'Paid after cancellation' };
    }
    const wasPending = booking.status === 'pending';
    if (wasPending && booking.paymentStatus === 'paid') {
      booking.status = 'confirmed';
      await booking.save({ transaction: t });
      if (booking.promoCodeId && booking.userId) await markPromoUsed(booking.userId, booking.promoCodeId, t);
    }
    await BookingEvent.create({ bookingId: booking.id, type: 'payment', amount: payment.amount / 100, note: `Razorpay ${payment.method || ''} ${payment.id}`.trim() }, { transaction: t });
    if (!invoiceBlocker(booking)) issue = booking.id;
    return { status: 'processed' };
  });
  if (issue) await issueInvoice(issue).catch((e) => logger.warn(`Invoice after webhook payment failed: ${e.message}`));
  return result;
};

/** Record a Razorpay refund against the order of the refunded payment */
const applyRefund = async (refund) => sequelize.transaction(async (t) => {
  const original = await Payment.findOne({ where: { gatewayPaymentId: refund.payment_id, kind: 'payment' }, transaction: t });
  if (!original?.bookingId) return { status: 'ignored', note: 'Payment not in the ledger' };
  const booking = await Booking.findByPk(original.bookingId, { lock: t.LOCK.UPDATE, transaction: t });
  const recorded = await ledger.recordPayment(booking, {
    amount: refund.amount / 100, method: 'razorpay', source: 'webhook', kind: 'refund', gatewayPaymentId: refund.id, reference: refund.payment_id, note: 'Razorpay refund',
  }, t);
  if (!recorded.duplicate && Number(booking.amountPaid) <= 0) {
    booking.paymentStatus = 'refunded';
    await booking.save({ transaction: t });
  }
  return { status: 'processed', note: recorded.duplicate ? 'Already recorded' : null };
});

const razorpayWebhook = async (req, res) => {
  const raw = req.body;
  if (!paymentConfig.webhookSecret) return res.status(503).json({ success: false, message: 'Webhook secret not configured' });
  if (!validSignature(raw, req.get('X-Razorpay-Signature'), paymentConfig.webhookSecret)) {
    logger.warn('Razorpay webhook with an invalid signature was rejected');
    return res.status(400).json({ success: false, message: 'Invalid signature' });
  }
  let event;
  try {
    event = JSON.parse(raw.toString('utf8'));
  } catch (error) {
    return res.status(400).json({ success: false, message: 'Invalid JSON' });
  }
  const eventId = String(req.get('X-Razorpay-Event-Id') || crypto.createHash('sha256').update(raw).digest('hex')).slice(0, 80);

  let record;
  try {
    [record] = await PaymentWebhookEvent.findOrCreate({
      where: { provider: 'razorpay', eventId },
      defaults: { eventType: String(event.event || '').slice(0, 60), payload: event, status: 'received' },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Could not store the event' });
  }
  if (['processed', 'ignored'].includes(record.status) && record.processedAt) {
    return res.status(200).json({ success: true, duplicate: true });
  }

  try {
    let outcome = { status: 'ignored', note: `Unhandled event ${event.event}` };
    const payment = event.payload?.payment?.entity;
    if ((event.event === 'payment.captured' || event.event === 'order.paid') && payment && payment.status === 'captured') {
      // Order notes are set by our server when the Razorpay order is created; fetch them if the event lacks them
      const notes = event.payload?.order?.entity?.notes || (payment.order_id ? (await paymentService.fetchOrder(payment.order_id)).notes : null);
      outcome = await applyCapture(payment, notes);
    } else if (event.event === 'payment.failed' && payment) {
      const order = payment.order_id ? await paymentService.fetchOrder(payment.order_id).catch(() => null) : null;
      if (order?.notes?.purpose === 'booking' && order.notes.bookingId) {
        await BookingEvent.create({ bookingId: order.notes.bookingId, type: 'payment_failed', note: String(payment.error_description || 'Payment failed').slice(0, 255) }).catch(() => {});
        outcome = { status: 'processed' };
      }
    } else if (event.event === 'refund.processed' && event.payload?.refund?.entity) {
      outcome = await applyRefund(event.payload.refund.entity);
    }
    record.status = outcome.status;
    record.error = outcome.note || null;
    record.processedAt = new Date();
    await record.save();
    return res.status(200).json({ success: true, status: outcome.status });
  } catch (error) {
    logger.error(`Razorpay webhook ${eventId} failed: ${error.message}`);
    record.status = 'failed';
    record.error = String(error.message).slice(0, 255);
    await record.save().catch(() => {});
    // 5xx so Razorpay retries later
    return res.status(500).json({ success: false, message: 'Processing failed; will retry' });
  }
};

module.exports = { razorpayWebhook, validSignature };
