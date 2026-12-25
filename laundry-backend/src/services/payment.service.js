const crypto = require('crypto');
const paymentConfig = require('../config/payment');

const RAZORPAY_API = 'https://api.razorpay.com/v1';

const paymentError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// creds: another account's { key, secret } (our own, for the business's subscription). Default: the business's.
const assertConfigured = (creds = paymentConfig) => {
  if (!creds.key || !creds.secret) {
    throw paymentError(503, 'Online payments are not available right now');
  }
};

const razorpayRequest = async (method, path, body, creds = paymentConfig) => {
  assertConfigured(creds);
  const auth = Buffer.from(`${creds.key}:${creds.secret}`).toString('base64');

  let response;
  try {
    response = await fetch(`${RAZORPAY_API}${path}`, {
      method,
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw paymentError(502, 'Could not reach the payment gateway. Please try again.');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.error?.description || response.statusText;
    throw paymentError(502, `Payment gateway error: ${detail}`);
  }
  return data;
};

/**
 * Create a Razorpay order. `amount` is in rupees; notes are set by the server
 * and returned untouched by Razorpay, so they can be trusted on verification.
 */
const createOrder = async ({ amount, receipt, notes, currency = paymentConfig.currency, creds = paymentConfig }) => {
  const order = await razorpayRequest('POST', '/orders', {
    amount: toPaise(amount),
    currency,
    receipt: String(receipt).slice(0, 40),
    notes,
  }, creds);
  return {
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
    key: creds.key,
  };
};

const fetchOrder = (orderId, creds) => razorpayRequest('GET', `/orders/${encodeURIComponent(orderId)}`, undefined, creds);
const fetchOrderPayments = async (orderId, creds) => (await razorpayRequest('GET', `/orders/${encodeURIComponent(orderId)}/payments`, undefined, creds)).items || [];

/** The latest try that failed, in Razorpay's own words, or null: { id, reason } */
const lastFailure = (payments) => {
  const p = payments.filter((x) => x.status === 'failed').sort((a, b) => (b.created_at || 0) - (a.created_at || 0))[0];
  return p ? { id: p.id, reason: String(p.error_description || p.error_reason || 'Razorpay gave no reason').slice(0, 300) } : null;
};

/**
 * Check the signature Razorpay Checkout returns after a successful payment.
 */
const verifySignature = ({ orderId, paymentId, signature }, creds = paymentConfig) => {
  assertConfigured(creds);
  const expected = crypto
    .createHmac('sha256', creds.secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/**
 * Verify a checkout result and return the paid Razorpay order.
 * Throws unless the signature is valid and the order is fully paid.
 */
const verifyPaidOrder = async ({ razorpayOrderId, razorpayPaymentId, razorpaySignature }, creds) => {
  const valid = verifySignature({
    orderId: razorpayOrderId,
    paymentId: razorpayPaymentId,
    signature: razorpaySignature,
  }, creds);
  if (!valid) throw paymentError(400, 'Payment verification failed');

  const order = await fetchOrder(razorpayOrderId, creds);
  if (order.status !== 'paid' || order.amount_paid < order.amount) {
    throw paymentError(400, 'Payment has not been completed');
  }
  return order;
};

const toPaise = (amount) => Math.round(parseFloat(amount) * 100);

module.exports = { createOrder, fetchOrder, fetchOrderPayments, lastFailure, verifySignature, verifyPaidOrder, toPaise };
