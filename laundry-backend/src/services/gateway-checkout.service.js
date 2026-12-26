const { Op } = require('sequelize');
const crypto = require('crypto');
const { sequelize } = require('../config/db');
const { GatewayCheckout } = require('../models/store-account.model');
const { IntegrationSetting } = require('../models/billing.model');
const { countryOf } = require('../config/countries');
const GATEWAYS = require('./gateways');
const integrations = require('./integration.service');
const paymentService = require('./payment.service');
const paymentConfig = require('../config/payment');
const storeAccount = require('./store-account.service');
const logger = require('../utils/logger');
const { toPaise } = require('../utils/money');

/**
 * Online payments of the business's customers, through the gateway its owner connected. Which gateways there are
 * depends on the business's country; one is in use at a time.
 *
 * Razorpay keeps its own flow (checkout inside the app). The others open a page of the gateway's: a row in
 * gateway_checkouts follows the payment, and settle() asks the gateway whether it was paid: when the customer comes
 * back, when the app asks, when the gateway calls, and every few minutes until it's decided.
 */
const HOUR = 60 * 60 * 1000;
const CUSTOMER_GATEWAYS = ['razorpay', ...Object.keys(GATEWAYS)];
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const gatewaysFor = async () => countryOf((await storeAccount.readAccount()).country).gateways;

const settingsOf = (row, environment = row?.environment) => ({ ...(row?.config?.[environment] || {}), ...integrations.secretsOf(row, environment) });
const missingFrom = (provider, settings) => {
  const { config, secrets } = GATEWAYS[provider].needs;
  return [...config, ...secrets].filter((k) => !settings[k]);
};

/** The gateway customers pay with now: { provider, environment, settings } or null */
const activeGateway = async (transaction) => {
  const offered = await gatewaysFor();
  const rows = await IntegrationSetting.findAll({ where: { provider: offered, enabled: true }, transaction });
  for (const provider of offered) {
    if (provider === 'razorpay') {
      if (paymentConfig.key && paymentConfig.secret) return { provider, environment: null, settings: null };
      continue;
    }
    const row = rows.find((r) => r.provider === provider);
    const settings = row && settingsOf(row);
    if (row && !missingFrom(provider, settings).length) return { provider, environment: row.environment, settings };
  }
  return null;
};

/** What the customer app shows: whether it can pay online, and with what */
const publicGateway = async () => {
  const active = await activeGateway();
  return active ? { online: true, gateway: active.provider } : { online: false, gateway: null };
};

/** One gateway at a time: switching one on switches the others off */
const keepOnly = (provider) => IntegrationSetting.update({ enabled: false }, { where: { provider: CUSTOMER_GATEWAYS.filter((p) => p !== provider), enabled: true } })
  .then(() => integrations.applyRuntimeConfig());

/**
 * Start a customer's payment. amount in rupees / dirhams…; notes: { purpose, bookingId, userId, … } as for Razorpay.
 * Razorpay: { gateway, orderId, amount, currency, key }. Others: { gateway, checkoutId, checkoutUrl, … }.
 */
const startPayment = async ({ amount, receipt, notes, description, baseUrl, transaction }) => {
  const active = await activeGateway(transaction);
  if (!active && !(await gatewaysFor()).includes('razorpay')) throw fail(503, 'Online payments are not available right now. Please choose another way to pay.');
  // Without keys the Razorpay service says so itself
  if (!active) return { ...await paymentService.createOrder({ amount, receipt, notes }), gateway: 'razorpay' };
  // The gateway's own words are for the owner (Test connection shows them), not for a customer
  const failed = (error) => {
    logger.error(`${active.provider} payment not started: ${error.message}`);
    return fail(502, 'Online payment is not working right now. Please try again, or choose another way to pay.');
  };
  if (active.provider === 'razorpay') {
    return { ...await paymentService.createOrder({ amount, receipt, notes }).catch((error) => { throw failed(error); }), gateway: 'razorpay' };
  }
  const account = await storeAccount.readAccount();
  const { currency } = countryOf(account.country);
  const row = await GatewayCheckout.create({
    id: crypto.randomUUID(), provider: active.provider, environment: active.environment, purpose: notes.purpose, userId: notes.userId, bookingId: notes.bookingId || null,
    amount: toPaise(amount), currency, notes: { ...notes, country: account.country },
  }, { transaction });
  const back = `${baseUrl}/api/v1/payments/checkout/${row.id}`;
  try {
    const { reference, url } = await GATEWAYS[active.provider].create(active.settings, {
      id: row.id, environment: active.environment, country: account.country, amount: row.amount, currency,
      description: String(description || receipt).slice(0, 60), returnUrl: `${back}/return`, callbackUrl: `${back}/callback`,
    });
    row.reference = reference;
    await row.save({ transaction });
    return { gateway: active.provider, checkoutId: row.id, checkoutUrl: url, orderId: row.id, amount: row.amount, currency, key: '' };
  } catch (error) {
    await row.update({ status: 'expired', error: String(error.message).slice(0, 255) }, { transaction });
    throw failed(error);
  }
};

/** The paid money goes to its order or wallet, in the same transaction that closes the checkout */
const apply = async (row, paymentId, t) => {
  if (row.purpose === 'booking') {
    const { applyCaptureIn } = require('../controllers/webhook.controller');
    return applyCaptureIn({ id: paymentId, amount: row.amount, order_id: row.id, method: null }, row.notes, t, row.provider);
  }
  if (row.purpose === 'wallet_recharge') {
    const { creditRecharge } = require('../controllers/wallet.controller');
    await creditRecharge({ userId: row.userId, payAmount: Number(row.notes.payAmount), creditAmount: Number(row.notes.creditAmount), packageId: row.notes.packageId || null, paymentId, paymentMethod: 'card' }, t);
    return {};
  }
  throw new Error(`Unknown purpose ${row.purpose}`);
};

/** Ask the gateway, and record the payment once. Returns the checkout. */
const settle = async (id) => {
  const row = await GatewayCheckout.findByPk(id);
  if (!row || !row.reference || ['paid', 'expired', 'review'].includes(row.status)) return row;
  const setting = await integrations.getRow(row.provider);
  const answer = await GATEWAYS[row.provider].fetch(settingsOf(setting, row.environment), row);
  let after = null;
  await sequelize.transaction(async (t) => {
    await row.reload({ lock: t.LOCK.UPDATE, transaction: t });
    if (['paid', 'expired', 'review'].includes(row.status)) return;
    if (answer.state !== 'paid') {
      // Failed isn't the end: the customer may try another card on the same page
      row.status = answer.state === 'failed' ? 'failed' : 'open';
      if (Date.now() - new Date(row.created_at).getTime() > 25 * HOUR) row.status = 'expired';
    } else if (answer.amount !== row.amount || answer.currency !== row.currency) {
      row.status = 'review';
      row.error = `Paid ${answer.amount} ${answer.currency}, expected ${row.amount} ${row.currency}`;
      logger.error(`Checkout ${row.id}: ${row.error}`);
    } else {
      after = await apply(row, answer.paymentId, t);
      const lost = after.status === 'ignored'; // paid, but its order is gone: someone must look at it
      Object.assign(row, { status: lost ? 'review' : 'paid', gatewayPaymentId: answer.paymentId, error: lost ? after.note : null });
    }
    await row.save({ transaction: t });
  });
  if (after?.issue) {
    const { issueInvoice } = require('./invoice.service');
    await issueInvoice(after.issue).catch((e) => logger.warn(`Invoice after payment failed: ${e.message}`));
  }
  return row;
};

/** Undecided payments: the new ones on every run, the older ones once an hour (until they expire) */
let runs = 0;
const settleOpen = async () => {
  runs += 1;
  const since = Date.now() - (runs % 20 === 1 ? 72 : 1) * HOUR;
  const rows = await GatewayCheckout.findAll({ where: { status: ['open', 'failed'], reference: { [Op.ne]: null }, created_at: { [Op.gt]: new Date(since) } }, attributes: ['id'], order: [['created_at', 'DESC']], limit: 100 });
  for (const { id } of rows) await settle(id).catch((e) => logger.warn(`Checkout ${id} not checked: ${e.message}`));
};

module.exports = { CUSTOMER_GATEWAYS, GATEWAYS, gatewaysFor, settingsOf, missingFrom, activeGateway, publicGateway, keepOnly, startPayment, settle, settleOpen };
