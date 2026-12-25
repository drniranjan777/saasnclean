const logger = require('../utils/logger');
const { COUNTRIES } = require('../config/countries');
const paymentService = require('./payment.service');
const storeSms = require('./store-sms.service');

/**
 * What the stores' owners pay us goes into one Razorpay account: ours. Its keys are only on NClean's own server
 * (WEBSITE_ENABLED=1), in our Super Admin → Store subscription, with one webhook for all stores. What a store's
 * customers pay has nothing to do with this: that goes to the store's own gateway.
 *
 * In a store: `central`, `status`, `ask`. The store asks our server to start and to check a payment; the price, the plan
 * and the added time stay with the store. On our server: `ready`, `order`, `verify`, `find`, and `passOn`, which tells a
 * store at once that Razorpay reported its payment. The token is the one for SMS (store-sms.service.js).
 */
const problem = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// ===== In a store =====

/** Not in a free trial from the website: that one is not paid for here */
const central = () => storeSms.central() && process.env.TRIAL_STORE !== '1';

const ask = async (what, body = {}, ms = 25000) => {
  let res; let answer;
  try {
    res = await storeSms.post(`/store-pay/${what}`, body, ms);
    answer = await res.json();
  } catch (e) {
    logger.error(`NClean payments: ${e.message}`);
    throw problem(503, 'The payment service did not answer. Please try again in a minute.');
  }
  if (res.ok) return answer.data;
  logger.error(`NClean payments: ${res.status} ${answer.message}`);
  // A wrong token or address is ours to mend
  throw [400, 422, 502, 503].includes(res.status) ? problem(res.status, answer.message) : problem(503, 'Online payments are not available right now');
};

let known = null; // { at, value }
/** { ready, environment }: can our account take payments? Kept for a minute, since the owner's pages ask often. */
const status = async () => {
  if (known && Date.now() - known.at < 60000) return known.value;
  const value = await ask('ready', {}, 5000).catch(() => known?.value || { ready: false });
  known = { at: Date.now(), value };
  return value;
};
const forget = () => { known = null; };

// ===== On our server =====

const ourCredentials = () => require('./store-account.service').platformCredentials();
const credentials = async () => {
  const creds = await ourCredentials();
  if (!creds) throw problem(503, 'Online renewal is not set up yet. Please contact support to renew.');
  return creds;
};
const ready = async () => {
  const creds = await ourCredentials();
  return creds ? { ready: true, environment: creds.environment } : { ready: false };
};

const CURRENCIES = new Set(Object.values(COUNTRIES).map((c) => c.currency));
const order = async ({ code, paymentId, period, amount, currency }) => {
  if (!/^[0-9a-f-]{36}$/i.test(String(paymentId)) || !['monthly', 'yearly'].includes(period) || typeof amount !== 'number' || !(amount >= 1 && amount <= 2000000) || !CURRENCIES.has(currency)) throw problem(422, 'The payment details are not right');
  const creds = await credentials();
  const made = await paymentService.createOrder({ amount, currency, receipt: `plan-${paymentId}`, notes: { purpose: 'store_plan', paymentId, period, store: code }, creds });
  return { ...made, environment: creds.environment };
};

/** Only what a store needs of an order, and only of its own */
const ofStore = (code, o) => {
  if (o.notes?.purpose !== 'store_plan' || o.notes?.store !== code) throw problem(404, 'Payment not found');
  return { id: o.id, status: o.status, amount: o.amount, amount_paid: o.amount_paid, currency: o.currency, notes: o.notes };
};
const verify = async ({ code, razorpayOrderId, razorpayPaymentId, razorpaySignature }) => {
  if (![razorpayOrderId, razorpayPaymentId, razorpaySignature].every((v) => typeof v === 'string' && v)) throw problem(422, 'The payment details are missing');
  return { order: ofStore(code, await paymentService.verifyPaidOrder({ razorpayOrderId, razorpayPaymentId, razorpaySignature }, await credentials())) };
};
const find = async ({ code, orderId }) => {
  if (!/^order_\w{1,60}$/.test(String(orderId))) throw problem(422, 'The payment details are missing');
  const creds = await credentials();
  const found = ofStore(code, await paymentService.fetchOrder(orderId, creds));
  if (found.status === 'created') return { order: found }; // nobody tried to pay yet
  const payments = await paymentService.fetchOrderPayments(orderId, creds);
  return { order: found, gatewayPaymentId: payments.find((p) => p.status === 'captured')?.id, failed: paymentService.lastFailure(payments) };
};

/**
 * Razorpay reported a payment that is not of this server's own store: tells the store it belongs to, which then asks
 * us for it (`find`). A store that can't be reached now finds the payment by itself: it asks every 10 minutes.
 */
const passOn = async (orderId, gatewayPaymentId) => {
  try {
    const { notes } = await paymentService.fetchOrder(orderId, await credentials());
    if (notes?.purpose !== 'store_plan' || !/^[A-Z0-9]{3,20}$/.test(String(notes.store))) return false; // the account may serve something else too
    const panel = new URL(await require('./website-account.service').panelLogin()).origin; // the Company Codes are at /clients there
    const { data } = await (await fetch(`${panel}/clients/${notes.store}`, { signal: AbortSignal.timeout(8000) })).json();
    if (!data?.apiUrl) throw new Error(`${notes.store} is not in the Company Codes, or is switched off`);
    const res = await fetch(`${data.apiUrl}/payments/platform/webhook`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'order.paid', payload: { payment: { entity: { id: gatewayPaymentId, order_id: orderId } } } }),
    });
    if (!res.ok) throw new Error(`${notes.store} answered ${res.status}`);
    return true;
  } catch (e) {
    logger.warn(`Subscription payment ${orderId} not passed on: ${e.message}. Its store checks again by itself.`);
    return false;
  }
};

module.exports = { central, ask, status, forget, ready, order, verify, find, passOn };
