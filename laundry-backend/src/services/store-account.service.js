const { Op } = require('sequelize');
const { sequelize } = require('../config/db');
const { StoreAccount, StorePlan, StorePlanPayment } = require('../models/store-account.model');
const { Location } = require('../models/location.model');
const { countryOf, planTaxOf, symbolOf, COUNTRIES } = require('../config/countries');
const { TIME_ZONE, UTC_OFFSET } = require('../config/store-time');
const { PHONE, TAX, REGIONS } = require('../config/store-country');
const paymentService = require('./payment.service');
const storePay = require('./store-pay.service');
const integrations = require('./integration.service');
const logger = require('../utils/logger');
const { toPaise } = require('../utils/money');

/**
 * The business's own subscription with us: a trial, then Monthly or Yearly, renewed by hand (nothing is charged by
 * itself). When it ends, the store panel and owner app lock and the customer app takes no new orders, until it is
 * renewed. Nothing is deleted.
 *
 * It ends at the end of a day in the business's country, so "until 31 December" means all of that day.
 */
const PERIODS = { monthly: { label: 'Monthly', months: 1 }, yearly: { label: 'Yearly', months: 12 } };
// Time we give or are paid for outside the two plans on sale
const MONTHS = [1, 2, 3, 6, 12];
const periodFor = (months) => ({ 1: 'monthly', 12: 'yearly' }[months] || `${months} months`);
const labelOf = (period) => PERIODS[period]?.label || period;
const MAX_LOCATIONS = 500;
const TRIAL_DAYS = 7;
const WARN_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;
const PLATFORM = 'platform_razorpay'; // our Razorpay account (Super Admin), never the business's own
const LOCKED_CODE = 'SUBSCRIPTION_ENDED';

const accountError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// ===== Days, in the business's country =====

/** The last moment of the local day `days` after `from` */
const endOfDay = (from, days, offset) => {
  const local = new Date(from.getTime() + offset * 60000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days + 1) - offset * 60000 - 1000);
};
/** The end of the same day `months` later (31 January + 1 month = 28 or 29 February) */
const addMonths = (from, months, offset) => {
  const local = new Date(from.getTime() + offset * 60000);
  const last = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + months, Math.min(local.getUTCDate(), last) + 1) - offset * 60000 - 1000);
};
const localDay = (date, offset) => (date ? new Date(new Date(date).getTime() + offset * 60000).toISOString().slice(0, 10) : null);

// ===== The account =====

const OFF = { country: 'IN', arabicEnabled: false, billing: 'off', onTrial: false, period: null, paidUntil: null, maxLocations: null };
const CACHE_MS = 15 * 1000;
let cache = null; // { at, value }
const forget = () => { cache = null; };

/** The account's row, kept for a few seconds since every request asks. A database without the table never locks. */
const readAccount = async () => {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  let value;
  try {
    value = (await StoreAccount.findByPk(1, { raw: true })) || OFF;
  } catch (error) {
    // 42P01: the table isn't there yet (migration 041 not run); 42703: no limit of stores yet (050)
    if (error.original?.code === '42703') value = { ...OFF, ...(await StoreAccount.findByPk(1, { attributes: { exclude: ['maxLocations'] }, raw: true })) };
    else if (error.original?.code === '42P01') value = OFF;
    else throw error;
  }
  cache = { at: Date.now(), value };
  return value;
};

/** status: off | trial | active | ended; what every screen and check goes by */
const statusOf = (account, now = Date.now()) => {
  const { offset } = countryOf(account.country);
  if (account.billing !== 'on' || !account.paidUntil) return { status: 'off', locked: false, daysLeft: null, endsOn: null, warn: false };
  const until = new Date(account.paidUntil);
  const locked = until.getTime() <= now;
  // Whole days after today: 0 = ends today
  const daysLeft = locked ? 0 : Math.round((Date.parse(localDay(until, offset)) - Date.parse(localDay(new Date(now), offset))) / DAY);
  return {
    status: locked ? 'ended' : account.onTrial ? 'trial' : 'active',
    locked, daysLeft, endsOn: localDay(until, offset), warn: locked || daysLeft <= WARN_DAYS,
  };
};

const isLocked = async () => statusOf(await readAccount()).locked;

// Phone numbers, tax and places follow STORE_COUNTRY, like the clock
const STORE_RULES = { phone: PHONE, tax: TAX, regions: REGIONS };
const countryView = (account) => {
  const c = countryOf(account.country);
  return {
    code: account.country, name: c.name, currency: c.currency, symbol: c.symbol, locale: c.locale, arabic: !!account.arabicEnabled, timeZone: TIME_ZONE, utcOffset: UTC_OFFSET, ...STORE_RULES,
  };
};

/** Locked row for a change (made on first use) */
const accountForUpdate = async (t) => {
  await StoreAccount.findOrCreate({ where: { id: 1 }, defaults: { id: 1 }, transaction: t });
  return StoreAccount.findByPk(1, { lock: t.LOCK.UPDATE, transaction: t });
};

/** What is paid for a plan: its price, with the tax on top */
const costOf = (plan) => {
  const price = toPaise(plan.price);
  const tax = Math.round((price * Number(plan.taxPercent)) / 100);
  return { tax: tax / 100, total: (price + tax) / 100 };
};
const planView = (p) => ({
  country: p.country, period: p.period, label: PERIODS[p.period].label, price: Number(p.price), taxPercent: Number(p.taxPercent), taxName: planTaxOf(p.country).name, ...costOf(p),
  currency: p.currency, symbol: symbolOf(p.currency), description: p.description, isActive: p.isActive,
});
/** The plans on sale in one country, or every country's (Super Admin) */
const listPlans = async (country) => {
  const rows = await StorePlan.findAll({ where: country ? { country, isActive: true } : {} });
  return Object.keys(COUNTRIES).flatMap((c) => Object.keys(PERIODS).map((k) => rows.find((r) => r.country === c && r.period === k))).filter(Boolean).map(planView);
};

/** paid | failed (Razorpay told why, in the note) | open: started, and not paid or not known yet */
const stateOf = (p) => (p.status === 'paid' ? 'paid' : p.note ? 'failed' : 'open');
const paymentView = (p, offset) => ({
  state: stateOf(p), startedAt: p.created_at, test: p.source === 'razorpay' && p.environment !== 'live',
  id: p.id, period: p.period, label: labelOf(p.period), amount: Number(p.amount), tax: Number(p.tax), currency: p.currency, symbol: symbolOf(p.currency),
  source: p.source, status: p.status, paidAt: p.paidAt, from: localDay(p.periodFrom, offset), to: localDay(p.periodTo, offset), reference: p.gatewayPaymentId, note: p.note,
});
/** What was paid; with `tries`, also what was started and not paid (for the Super Admin only) */
const listPayments = async (offset, { tries = false, limit = 50 } = {}) => (await StorePlanPayment.findAll({ where: tries ? {} : { status: 'paid' }, order: [[sequelize.literal('COALESCE(paid_at, created_at)'), 'DESC']], limit })).map((p) => paymentView(p, offset));

// ===== Our Razorpay account =====

const platformCredentials = async () => {
  const row = await integrations.getRow(PLATFORM);
  if (!row?.enabled) return null;
  const c = integrations.razorpayCredentials(row);
  if (!c.keyId || !c.keySecret) return null;
  return { key: c.keyId, secret: c.keySecret, webhookSecret: c.webhookSecret, environment: row.environment };
};

/**
 * How this store's owner can pay us, the best first: `ours`, through NClean's own server, which has the keys for all stores;
 * or `creds`, keys saved on this server (our own server, or a store from before). A payment may have been started the other way.
 */
const waysToPay = async () => {
  const ways = [];
  if (storePay.central()) {
    const { ready, environment } = await storePay.status();
    if (ready) ways.push({ ours: true, environment });
  }
  const creds = await platformCredentials();
  if (creds) ways.push({ creds, environment: creds.environment });
  return ways;
};
const canPayOnline = async () => (await waysToPay()).length > 0;

// ===== Buying time =====

/** Adds the paid period to the account: from the end date when it still runs, else from today. The caller holds the row. */
const extend = async (account, period, t, months = PERIODS[period].months) => {
  const { offset } = countryOf(account.country);
  const now = new Date();
  const running = account.billing === 'on' && account.paidUntil && new Date(account.paidUntil) > now;
  const from = running ? new Date(account.paidUntil) : now;
  const to = addMonths(from, months, offset);
  account.billing = 'on';
  account.onTrial = false;
  account.period = period;
  account.paidUntil = to;
  await account.save({ transaction: t });
  return { from, to };
};

/** POST …/order: a Razorpay order in our account for a plan. The price is always the server's. */
const startPayment = async (period, actorId) => {
  if (!PERIODS[period]) throw accountError(422, 'Choose the monthly or the yearly plan');
  const plan = await StorePlan.findOne({ where: { country: (await readAccount()).country, period, isActive: true } });
  if (!plan) throw accountError(404, 'This plan is not on sale now. Please contact support.');
  const [way] = await waysToPay();
  if (!way) throw accountError(503, 'Online renewal is not set up yet. Please contact support to renew.');
  const { tax, total } = costOf(plan);
  const row = StorePlanPayment.build({ period, amount: total, tax, currency: plan.currency, source: 'razorpay', actorId });
  const { environment = way.environment, ...order } = way.ours ? await storePay.ask('order', { paymentId: row.id, period, amount: total, currency: plan.currency }) : await paymentService.createOrder({
    amount: total, currency: plan.currency, receipt: `plan-${row.id}`, notes: { purpose: 'store_plan', paymentId: row.id, period }, creds: way.creds,
  });
  Object.assign(row, { gatewayOrderId: order.orderId, environment });
  await row.save();
  return { ...order, period, label: PERIODS[period].label };
};

/**
 * Applies a paid Razorpay order, once: the browser's answer, the webhook and the later check may all arrive for the
 * same payment. `order` is Razorpay's own record, fetched by us.
 */
const settle = async (order, gatewayPaymentId) => {
  const done = await sequelize.transaction(async (t) => {
    const account = await accountForUpdate(t); // first, so two answers for one payment wait for each other
    const row = await StorePlanPayment.findOne({ where: { gatewayOrderId: order.id }, transaction: t });
    if (!row) throw accountError(404, 'Payment not found');
    if (row.status === 'paid') return { row, repeated: true };
    if (order.notes?.purpose !== 'store_plan' || order.notes?.paymentId !== row.id) throw accountError(400, 'This payment is not for the subscription');
    if (order.status !== 'paid' || order.amount !== toPaise(row.amount) || order.amount_paid < order.amount || order.currency !== row.currency) {
      throw accountError(400, 'The payment is not complete');
    }
    const { from, to } = await extend(account, row.period, t);
    Object.assign(row, { status: 'paid', gatewayPaymentId: gatewayPaymentId || null, note: null, periodFrom: from, periodTo: to, paidAt: new Date() });
    await row.save({ transaction: t });
    return { row, repeated: false };
  });
  forget();
  return done;
};

/** The checkout's answer in the browser: the signature first, then Razorpay's own record of the order */
const confirmPayment = async ({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) => {
  const [way] = await waysToPay();
  if (!way) throw accountError(503, 'Online renewal is not set up yet. Please contact support.');
  const paid = { razorpayOrderId, razorpayPaymentId, razorpaySignature };
  const order = way.ours ? (await storePay.ask('verify', paid)).order : await paymentService.verifyPaidOrder(paid, way.creds);
  return settle(order, razorpayPaymentId);
};

const findOrder = async (orderId, creds) => {
  const order = await paymentService.fetchOrder(orderId, creds);
  if (order.status === 'created') return { order }; // nobody tried to pay yet
  const payments = await paymentService.fetchOrderPayments(orderId, creds);
  return { order, gatewayPaymentId: payments.find((p) => p.status === 'captured')?.id, failed: paymentService.lastFailure(payments) };
};
/** Asks Razorpay about one payment that was started here, and applies it when it is paid → settled now? */
const checkPayment = async (row, ways) => {
  let trouble = accountError(503, 'Online payments are not set up');
  for (const way of ways.filter((w) => w.environment === row.environment)) {
    try {
      const { order, gatewayPaymentId, failed } = way.ours ? await storePay.ask('find', { orderId: row.gatewayOrderId }) : await findOrder(row.gatewayOrderId, way.creds);
      if (order.status === 'paid') return !(await settle(order, gatewayPaymentId)).repeated;
      // Only to be seen in the Super Admin. The owner may still pay the same order, so it stays open.
      if (failed && failed.id !== row.gatewayPaymentId) await StorePlanPayment.update({ note: failed.reason, gatewayPaymentId: failed.id }, { where: { id: row.id, status: 'created' } });
      return false;
    } catch (error) { trouble = error; }
  }
  throw trouble;
};
/** NClean's server says this order is paid. It is only a hint, from anyone: Razorpay's own record decides. → known here? */
const checkOrder = async (gatewayOrderId) => {
  const row = await StorePlanPayment.findOne({ where: { gatewayOrderId } });
  if (!row) return false;
  if (row.status !== 'paid') await checkPayment(row, await waysToPay());
  return true;
};

/** Payments started in the last days whose answer never came (browser closed, no network): ask Razorpay */
let checking = null;
const checkOpenPayments = () => {
  checking = checking || (async () => {
    const ways = await waysToPay();
    if (!ways.length) return 0;
    const open = await StorePlanPayment.findAll({
      where: { status: 'created', source: 'razorpay', environment: ways.map((w) => w.environment), created_at: { [Op.gt]: new Date(Date.now() - 3 * DAY) } },
      order: [['created_at', 'DESC']], limit: 10,
    });
    let settled = 0;
    for (const row of open) {
      try {
        if (await checkPayment(row, ways)) settled += 1;
      } catch (error) {
        logger.warn(`Subscription payment ${row.gatewayOrderId} not checked: ${error.message}`);
      }
    }
    return settled;
  })().finally(() => { checking = null; });
  return checking;
};

// ===== Super Admin =====

/** Create or change a country's Monthly / Yearly plan (the store's own country unless given), in that country's currency */
const savePlan = async (period, body = {}) => {
  if (!PERIODS[period]) throw accountError(404, 'There are two plans: monthly and yearly');
  const country = body.country ?? (await readAccount()).country;
  if (typeof country !== 'string' || !Object.hasOwn(COUNTRIES, country)) throw accountError(422, 'Choose a country from the list');
  const existing = await StorePlan.findOne({ where: { country, period } });
  const values = {
    price: body.price ?? existing?.price,
    taxPercent: body.taxPercent ?? existing?.taxPercent ?? planTaxOf(country).percent,
    currency: countryOf(country).currency,
    description: body.description === undefined ? existing?.description ?? null : String(body.description || '').trim().slice(0, 300) || null,
    isActive: typeof body.isActive === 'boolean' ? body.isActive : existing?.isActive ?? true,
  };
  const price = Number(values.price);
  if (values.price === '' || values.price === null || !Number.isFinite(price) || price < 1 || price > 1000000) throw accountError(422, 'Enter a price from 1 to 10,00,000');
  values.price = Math.round(price * 100) / 100;
  const tax = Number(values.taxPercent);
  if (values.taxPercent === '' || !Number.isFinite(tax) || tax < 0 || tax > 100) throw accountError(422, 'Enter a tax from 0 to 100%');
  values.taxPercent = Math.round(tax * 100) / 100;
  if (existing) await existing.update(values); else await StorePlan.create({ country, period, ...values });
  return planView(await StorePlan.findOne({ where: { country, period } }));
};

const change = async (fn) => {
  const account = await sequelize.transaction(async (t) => {
    const row = await accountForUpdate(t);
    await fn(row, t);
    await row.save({ transaction: t });
    return row;
  });
  forget();
  return account.get({ plain: true });
};

const setCountry = (code, arabicEnabled) => change((a) => {
  if (code !== undefined) {
    if (!COUNTRIES[code]) throw accountError(422, 'Choose a country from the list');
    if (code !== a.country) a.arabicEnabled = COUNTRIES[code].arabic;
    a.country = code;
  }
  if (typeof arabicEnabled === 'boolean') a.arabicEnabled = arabicEnabled;
});

/** A trial from today. Refused while a paid plan runs: it would shorten what was paid for. */
const startTrial = (days = TRIAL_DAYS) => {
  if (!Number.isInteger(days) || days < 1 || days > 90) throw accountError(422, 'A trial is 1 to 90 days');
  return change((a) => {
    if (statusOf(a).status === 'active') throw accountError(409, 'A paid plan is running. Change its end date instead.');
    Object.assign(a, { billing: 'on', onTrial: true, period: null, paidUntil: endOfDay(new Date(), days, countryOf(a.country).offset) });
  });
};

/** Works until the end of this day (a past day locks now) */
const setEndDate = (day) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day)) || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) throw accountError(422, 'Choose a date');
  if (day < '2020-01-01' || day > '2100-01-01') throw accountError(422, 'Choose a date');
  return change((a) => {
    a.paidUntil = new Date(Date.parse(day) + DAY - countryOf(a.country).offset * 60000 - 1000);
    a.billing = 'on';
  });
};

/**
 * Gives 1, 2, 3, 6 or 12 months for what the business paid us (0: for free), after the time it still has.
 * `shownEnd`: the last day the page showed. When it has changed since, nothing is added: a second click, or a colleague.
 */
const giveMonths = async ({ months, amount, note, shownEnd } = {}, actorId) => {
  if (!MONTHS.includes(months)) throw accountError(422, `Choose ${MONTHS.slice(0, -1).join(', ')} or ${MONTHS.at(-1)} months`);
  const paid = amount === '' || amount === null || typeof amount === 'boolean' ? NaN : Number(amount);
  if (!Number.isFinite(paid) || paid < 0 || paid > 10000000) throw accountError(422, 'Enter the amount received, or 0 when it is free');
  await sequelize.transaction(async (t) => {
    const account = await accountForUpdate(t);
    if (shownEnd !== undefined && (shownEnd || null) !== statusOf(account).endsOn) throw accountError(409, 'The last day has changed meanwhile. Check it, then add the months again if they are still missing.');
    const { from, to } = await extend(account, periodFor(months), t, months);
    await StorePlanPayment.create({
      period: periodFor(months), amount: Math.round(paid * 100) / 100, tax: 0, currency: countryOf(account.country).currency, source: 'manual', status: 'paid',
      periodFrom: from, periodTo: to, paidAt: new Date(), note: String(note || '').trim().slice(0, 300) || null, actorId,
    }, { transaction: t });
  });
  forget();
};

// ===== How many stores it may have =====

/** null: no limit. A number below what is open closes nothing; no more can be opened. */
const setLimit = (max) => {
  if (max !== null && (!Number.isInteger(max) || max < 1 || max > MAX_LOCATIONS)) throw accountError(422, `Stores allowed: 1 to ${MAX_LOCATIONS}, or no limit`);
  return change((a) => { a.maxLocations = max; });
};
const openStores = (transaction) => Location.count({ where: { isActive: true }, transaction });
/** { allowed (null: no limit), used } */
const storesOf = async (account) => ({ allowed: account.maxLocations ?? null, used: await openStores() });
/** Call before a store is opened, in its transaction: two at once wait for each other here */
const assertRoom = async (t) => {
  const { maxLocations } = await accountForUpdate(t);
  if (maxLocations === null || maxLocations === undefined) return;
  const used = await openStores(t);
  if (used >= maxLocations) throw accountError(409, `Your plan allows ${maxLocations} store${maxLocations === 1 ? '' : 's'}, and ${used} ${used === 1 ? 'is' : 'are'} open. Contact NClean to add more.`);
};

/** Never locks, no alerts (a business you don't charge) */
const switchOff = () => change((a) => { Object.assign(a, { billing: 'off', onTrial: false, paidUntil: null, period: null }); });

/** Paid outside Razorpay (cash, bank transfer): the same period is added */
const recordManual = async (period, { amount, note } = {}, actorId) => {
  if (!PERIODS[period]) throw accountError(422, 'Choose monthly or yearly');
  const { country } = await readAccount();
  const plan = await StorePlan.findOne({ where: { country, period } });
  const cost = plan && costOf(plan);
  const paid = amount === undefined || amount === '' ? cost?.total ?? NaN : Number(amount);
  if (!Number.isFinite(paid) || paid < 0 || paid > 1000000) throw accountError(422, 'Enter the amount received');
  await sequelize.transaction(async (t) => {
    const account = await accountForUpdate(t);
    const { from, to } = await extend(account, period, t);
    await StorePlanPayment.create({
      period, amount: paid, tax: paid === cost?.total ? cost.tax : 0, currency: countryOf(country).currency, source: 'manual', status: 'paid',
      periodFrom: from, periodTo: to, paidAt: new Date(), note: String(note || '').trim().slice(0, 300) || null, actorId,
    }, { transaction: t });
  });
  forget();
};

module.exports = {
  PERIODS, TRIAL_DAYS, PLATFORM, LOCKED_CODE, accountError, endOfDay, addMonths, statusOf, readAccount, isLocked, countryView, forget,
  listPlans, listPayments, paymentView, platformCredentials, canPayOnline, checkOrder, startPayment, settle, confirmPayment, checkOpenPayments,
  savePlan, setCountry, startTrial, setEndDate, switchOff, recordManual, MONTHS, giveMonths, setLimit, storesOf, assertRoom,
};
