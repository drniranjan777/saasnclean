const crypto = require('crypto');
const { Op, fn, col } = require('sequelize');
const env = require('../config/env');
const logger = require('../utils/logger');
const { COUNTRIES } = require('../config/countries');

/**
 * One SMS provider for all stores: ours. Its keys are only on NClean's own server (WEBSITE_ENABLED=1), in our Super Admin.
 * A store asks that server to deliver a login code, and nobody has to set up SMS in a store.
 *
 * In a store (NCLEAN_SMS_CODE and NCLEAN_SMS_TOKEN, given by laundry-trials or scripts/store-sms-token.js): `central`,
 * `send`, `check`. On our server: `deliver`, `verify`, `usage`. A store's token is made from our TRIALS_TOKEN and its
 * Company Code: it works for that store alone, and opens only this and the store's subscription payments (store-pay.service.js).
 */
const UNAVAILABLE = 'OTP service is not available right now. Please try again later.';
const problem = (statusCode, message, more) => Object.assign(new Error(message), { statusCode, ...more });

// ===== In a store =====

const central = () => !!(process.env.NCLEAN_SMS_CODE && process.env.NCLEAN_SMS_TOKEN);

let found = ''; // our server's address, from the Company Codes
const address = async () => {
  if (process.env.NCLEAN_SMS_URL) return process.env.NCLEAN_SMS_URL.replace(/\/+$/, '');
  if (!found) {
    const res = await fetch(`${process.env.NCLEAN_DIRECTORY_URL}/clients/NCLEAN`, { signal: AbortSignal.timeout(4000) });
    found = (await res.json()).data?.apiUrl || '';
    if (!found) throw new Error('NCLEAN is not in the Company Codes');
  }
  return found;
};

/** Asks our server something as this store. Throws when there is no answer; `asked`: the question did go out. */
const post = async (path, body, ms) => {
  let asked = false;
  try {
    const url = `${await address()}${path}`;
    asked = true;
    return await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(ms),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.NCLEAN_SMS_TOKEN}` },
      body: JSON.stringify({ code: process.env.NCLEAN_SMS_CODE, ...body }),
    });
  } catch (e) {
    found = ''; // it may have moved
    throw Object.assign(new Error(e.message), { name: e.name, asked });
  }
};

const ask = async (what, body) => {
  const { CODE } = require('../config/store-country');
  let res; let answer;
  try {
    res = await post(`/store-sms/${what}`, { country: CODE, ...body }, 17000); // the apps wait 20 s
    answer = await res.json();
  } catch (e) {
    found = ''; // it may have moved
    logger.error(`NClean SMS: ${e.message}`);
    throw problem(503, UNAVAILABLE, { providerDetail: 'NClean’s SMS service did not answer', timedOut: (!!res || e.asked) && e.name === 'TimeoutError' });
  }
  if (res.ok) return answer.data;
  logger.error(`NClean SMS: ${res.status} ${answer.message}`);
  // What the customer can do something about is told; a wrong token or address is ours to mend
  throw [410, 422, 429, 502, 503].includes(res.status) ? problem(res.status, answer.message) : problem(503, UNAVAILABLE);
};
/** → { provider, checks: the provider made its own code and checks it, late: it may still arrive } */
const send = (phone, otp) => ask('send', { phone, otp });
const check = async (phone, otp) => (await ask('check', { phone, otp })).ok === true;

// ===== On our server =====

const ACTION = 'store_sms'; // in auth_audit_logs, with `store:<CODE>` where a sign-in has its address
const tokenFor = (code) => crypto.createHmac('sha256', process.env.TRIALS_TOKEN).update(`store-sms:${code}`).digest('hex');
const allowed = (code, token) => {
  if (!process.env.TRIALS_TOKEN || !/^[A-Z0-9]{3,20}$/.test(String(code))) return false;
  const hash = (s) => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(hash(token), hash(tokenFor(code)));
};

const numberOf = (country, phone) => {
  if (!Object.hasOwn(COUNTRIES, String(country))) throw problem(422, 'Unknown country');
  const { dial, mobile } = COUNTRIES[country].phone;
  if (!new RegExp(`^${mobile}$`).test(String(phone))) throw problem(422, 'Please enter a valid mobile number');
  return `+${dial}${phone}`;
};

/** Every store has the limits of our OTP & SMS page for itself, so one that is abused can't use up the balance for all */
const withinLimits = async (store) => {
  const { AuthAuditLog } = require('../models/billing.model');
  const { hourly, daily } = await require('./otp-settings.service').smsLimits();
  for (const [hours, limit] of [[1, hourly], [24, daily]]) {
    if (!(limit > 0)) continue;
    const used = await AuthAuditLog.count({ where: { action: ACTION, outcome: 'sent', ip: store, created_at: { [Op.gte]: new Date(Date.now() - hours * 3600000) } } });
    if (used >= limit) {
      logger.error(`SMS limit reached by ${store}: ${used} in ${hours} h (limit ${limit}; Super Admin → OTP & SMS → SMS limits). Check for abuse before raising it.`);
      throw problem(503, 'OTP service is busy right now. Please try again later.');
    }
  }
};

const deliver = async ({ code, country, phone, otp }) => {
  const { AuthAuditLog } = require('../models/billing.model');
  const { smsFor } = require('./integration.service');
  const { maskPhone } = require('./sms.service');
  const to = numberOf(country, phone);
  if (!/^\d{4}$/.test(String(otp))) throw problem(422, 'No code');
  const store = `store:${code}`; const name = `${code}, ${maskPhone(to)}`;
  const { provider, creds } = smsFor(country);
  if (!provider) {
    if (env.NODE_ENV === 'production') {
      logger.error(`${code} asked for an OTP but no SMS provider is switched on for ${country} (Super Admin → OTP & SMS)`);
      throw problem(503, UNAVAILABLE);
    }
    logger.info(`[DEV] OTP of ${code} for ${to}: ${otp}`);
    return { provider: 'console' };
  }
  await withinLimits(store);
  const log = (outcome) => AuthAuditLog.create({ action: ACTION, outcome, provider, ip: store, phoneMasked: maskPhone(to) }).catch((e) => logger.error(`Store SMS not recorded: ${e.message}`));
  try {
    if (provider === 'twilio') await require('./twilio.service').startVerification(creds, to);
    else if (provider === 'bulksms') await require('./yourbulksms.service').sendOtp(creds, phone, otp);
    else await require('./infobip.service').sendOtp(creds, to, otp);
  } catch (e) {
    if (!e.timedOut) {
      await log('failed');
      logger.error(`OTP of ${name} failed: ${e.providerDetail || e.message}`);
      throw e;
    }
    await log('sent'); // it may have gone out, so it counts
    logger.warn(`OTP of ${name} may not have been sent: ${e.providerDetail}`);
    return { provider, late: true };
  }
  await log('sent');
  logger.info(`OTP of ${name} sent through ${provider}`);
  return { provider, checks: provider === 'twilio' };
};

/** Only for Twilio Verify, which makes and checks its own codes */
const verify = async ({ country, phone, otp }) => {
  const { provider, creds } = require('./integration.service').smsFor(country);
  const to = numberOf(country, phone);
  if (!/^\d{4,10}$/.test(String(otp))) return { ok: false };
  if (provider !== 'twilio') throw problem(410, 'This OTP is no longer valid. Please request a new OTP.');
  return { ok: await require('./twilio.service').checkVerification(creds, to, otp) };
};

/** [{ code, day, month }]: SMS sent for each store in the last 24 hours and 30 days, the busiest first */
const usage = async () => {
  const { AuthAuditLog } = require('../models/billing.model');
  const since = (hours) => AuthAuditLog.findAll({
    attributes: ['ip', [fn('COUNT', col('id')), 'n']], where: { action: ACTION, outcome: 'sent', created_at: { [Op.gte]: new Date(Date.now() - hours * 3600000) } }, group: ['ip'], raw: true,
  });
  const [month, day] = await Promise.all([since(720), since(24)]);
  return month.map((m) => ({ code: m.ip.slice(6), month: Number(m.n), day: Number(day.find((d) => d.ip === m.ip)?.n || 0) })).sort((a, b) => b.month - a.month).slice(0, 200);
};

module.exports = { central, post, send, check, tokenFor, allowed, deliver, verify, usage };
