const account = require('../services/store-account.service');
const { COUNTRIES, countryOf, planTaxOf } = require('../config/countries');
const { CODE } = require('../config/store-country');
const { StorePlanPayment } = require('../models/store-account.model');
const paymentService = require('../services/payment.service');
const { validSignature } = require('./webhook.controller');
const webhookAddress = require('../services/webhook-address.service');
const { sendSuccess, sendError } = require('../utils/response');
const { audit } = require('../services/audit.service');
const usage = require('../services/usage.service');
const storePay = require('../services/store-pay.service');
const website = require('../services/website.service');
const logger = require('../utils/logger');

const wrap = (fn) => async (req, res, next) => {
  try { return await fn(req, res); } catch (error) {
    if (error.statusCode) return sendError(res, error.statusCode, error.message);
    return next(error);
  }
};

// ===== Store panel and owner app =====

/** Everyone in the store gets the state; plans and payments are the owner's */
const view = async (role) => {
  const a = await account.readAccount();
  const out = { ...account.statusOf(a), period: a.period, country: account.countryView(a) };
  if (role !== 'admin') return out;
  const [plans, payments, canPayOnline, stores] = await Promise.all([account.listPlans(a.country), account.listPayments(countryOf(a.country).offset), account.canPayOnline(), account.storesOf(a)]);
  return { ...out, plans, payments, canPayOnline, stores };
};

/** GET /admin/store-subscription */
const getMine = wrap(async (req, res) => {
  if (req.user.role === 'admin' && await account.isLocked()) await account.checkOpenPayments().catch(() => {});
  return sendSuccess(res, 200, 'Subscription', await view(req.user.role));
});

/** POST /admin/store-subscription/order { period } (owner) */
const createOrder = wrap(async (req, res) => sendSuccess(res, 201, 'Payment started', await account.startPayment(String(req.body?.period || ''), req.user.id)));

/** POST /admin/store-subscription/verify: the ids Razorpay Checkout returned (owner) */
const verify = wrap(async (req, res) => {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body || {};
  if (![razorpayOrderId, razorpayPaymentId, razorpaySignature].every((v) => typeof v === 'string' && v)) return sendError(res, 422, 'The payment details are missing');
  const { row, repeated } = await account.confirmPayment({ razorpayOrderId, razorpayPaymentId, razorpaySignature });
  if (!repeated) await audit(req, { action: 'store_plan.paid', entity: 'store_plan_payment', entityId: row.id, after: { period: row.period, amount: row.amount, currency: row.currency } });
  return sendSuccess(res, 200, 'Payment received. Your subscription is renewed.', await view(req.user.role));
});

/** POST /admin/store-subscription/check: "I paid but it still shows as ended" (owner) */
const check = wrap(async (req, res) => {
  const n = await account.checkOpenPayments();
  return sendSuccess(res, 200, n ? 'Payment found. Your subscription is renewed.' : 'No new payment found yet. If money left your account, wait a few minutes and check again.', await view(req.user.role));
});

/** In a store, which has no keys: whoever calls, it only makes the store ask NClean's server about a payment started here */
const paidInStore = async (req, res) => {
  let orderId;
  try { orderId = JSON.parse(req.body.toString('utf8')).payload?.payment?.entity?.order_id; } catch { /* not JSON */ }
  try {
    const known = typeof orderId === 'string' && await account.checkOrder(orderId);
    return res.json({ success: true, status: known ? 'processed' : 'ignored' });
  } catch (error) {
    logger.error(`Subscription payment not checked: ${error.message}`);
    return res.status(500).json({ success: false, message: 'Processing failed; will retry' });
  }
};

/**
 * POST /payments/platform/webhook (raw body): our own Razorpay account. On our server it is the one webhook for all stores:
 * what a store's owner paid is passed on to that store, at this same address there.
 */
const webhook = async (req, res) => {
  const check = webhookAddress.answerTo(req); // our own test of a new address
  if (check) return res.json(check);
  if (storePay.central()) return paidInStore(req, res);
  const creds = await account.platformCredentials().catch(() => null);
  if (!creds?.webhookSecret) return res.status(503).json({ success: false, message: 'Webhook secret not configured' });
  if (!validSignature(req.body, req.get('X-Razorpay-Signature'), creds.webhookSecret)) return res.status(400).json({ success: false, message: 'Invalid signature' });
  try {
    const event = JSON.parse(req.body.toString('utf8'));
    const payment = event.payload?.payment?.entity;
    if (!['payment.captured', 'order.paid', 'payment.failed'].includes(event.event) || !payment?.order_id) return res.json({ success: true, status: 'ignored' });
    if (!await StorePlanPayment.count({ where: { gatewayOrderId: payment.order_id } })) {
      // Another store's, or not ours at all. Razorpay waits only 5 seconds, so it is not kept waiting for the store.
      if (!website.enabled()) return res.json({ success: true, status: 'ignored' });
      storePay.passOn(payment.order_id, payment.id);
      return res.json({ success: true, status: 'passed on' });
    }
    if (event.event === 'payment.failed') await account.checkOrder(payment.order_id); // keeps the reason, for the Super Admin
    else await account.settle(await paymentService.fetchOrder(payment.order_id, creds), payment.id);
    return res.json({ success: true, status: 'processed' });
  } catch (error) {
    logger.error(`Subscription webhook failed: ${error.message}`);
    return res.status(500).json({ success: false, message: 'Processing failed; will retry' });
  }
};

// ===== Super Admin =====

const superView = async () => {
  const a = await account.readAccount();
  const [plans, payments, canPayOnline, stores, used] = await Promise.all([account.listPlans(), account.listPayments(countryOf(a.country).offset, { tries: true }), account.canPayOnline(), account.storesOf(a), usage.ofStore(a.country)]);
  return {
    ...account.statusOf(a), period: a.period, country: account.countryView(a), plans, payments, canPayOnline, centralPay: storePay.central(), forAllStores: website.enabled(), trialDays: account.TRIAL_DAYS, months: account.MONTHS, stores, usage: used,
    // The clock, phones and tax are set by STORE_COUNTRY in the server's .env, not here
    clockDiffers: a.country !== CODE,
    countries: Object.entries(COUNTRIES).map(([code, c]) => ({ code, name: c.name, currency: c.currency, symbol: c.symbol, planTax: planTaxOf(code) })),
  };
};
const logged = async (req, action, fn) => {
  const before = await account.readAccount();
  const result = await fn();
  await audit(req, { action, entity: 'store_account', entityId: '1', before, after: await account.readAccount() });
  return result;
};

const getAccount = wrap(async (req, res) => sendSuccess(res, 200, 'Store account', await superView()));
const saveCountry = wrap(async (req, res) => {
  await logged(req, 'store_account.country', () => account.setCountry(req.body?.country, req.body?.arabicEnabled));
  return sendSuccess(res, 200, 'Saved', await superView());
});
const savePlan = wrap(async (req, res) => {
  const plan = await account.savePlan(req.params.period, req.body);
  await audit(req, { action: 'store_plan.save', entity: 'store_plan', entityId: `${plan.country}-${plan.period}`, after: plan });
  return sendSuccess(res, 200, `${plan.label} plan for ${countryOf(plan.country).name} saved`, await superView());
});
const startTrial = wrap(async (req, res) => {
  await logged(req, 'store_account.trial', () => account.startTrial(req.body?.days === undefined ? undefined : Number(req.body.days)));
  return sendSuccess(res, 200, 'Trial started', await superView());
});
const setEndDate = wrap(async (req, res) => {
  await logged(req, 'store_account.end_date', () => account.setEndDate(req.body?.date));
  return sendSuccess(res, 200, 'End date saved', await superView());
});
const recordManual = wrap(async (req, res) => {
  await logged(req, 'store_account.manual_payment', () => account.recordManual(req.body?.period, req.body, req.user.id));
  return sendSuccess(res, 200, 'Payment recorded and the time added', await superView());
});
const giveMonths = wrap(async (req, res) => {
  await logged(req, 'store_account.months', () => account.giveMonths(req.body, req.user.id));
  return sendSuccess(res, 200, 'The time is added', await superView());
});
const setLimit = wrap(async (req, res) => {
  await logged(req, 'store_account.limit', () => account.setLimit(req.body?.allowed));
  return sendSuccess(res, 200, 'Stores allowed saved', await superView());
});
const switchOff = wrap(async (req, res) => {
  await logged(req, 'store_account.off', () => account.switchOff());
  return sendSuccess(res, 200, 'This store now works without a subscription', await superView());
});

module.exports = { getMine, createOrder, verify, check, webhook, getAccount, saveCountry, savePlan, startTrial, setEndDate, recordManual, giveMonths, setLimit, switchOff };
