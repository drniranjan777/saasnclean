const crypto = require('crypto');
const { COUNTRIES } = require('../config/countries');
const logger = require('../utils/logger');

/** Trial, demo and clients' stores, made and run by laundry-trials on this machine (TRIALS_URL, TRIALS_TOKEN in .env) */
const enabled = () => !!(process.env.TRIALS_URL && process.env.TRIALS_TOKEN);
const supports = (country) => Object.hasOwn(COUNTRIES, country);

// T and 8 more; without 0/O and 1/I, which are mixed up when typed
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => `T${Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')}`;

/** `tell`: our own team asks, so what the service says about a wrong entry is shown to them */
const ask = async (path, body, timeout, tell = false) => {
  let res; let answer;
  try {
    res = await fetch(`${process.env.TRIALS_URL.replace(/\/+$/, '')}${path}`, {
      method: 'POST', signal: AbortSignal.timeout(timeout), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.TRIALS_TOKEN}` }, body: JSON.stringify(body),
    });
    answer = await res.json();
  } catch (e) {
    logger.error(`Trial stores: ${e.message}`);
    throw Object.assign(new Error('Your store could not be opened. Please try again in a minute.'), { statusCode: 503 });
  }
  if (res.ok) return answer.data;
  if (tell && [404, 409, 422, 503].includes(res.status)) throw Object.assign(new Error(answer.message), { statusCode: res.status });
  logger.error(`Trial stores: ${res.status} ${answer.message}`);
  throw Object.assign(new Error('Your store could not be opened. Please try again in a minute.'), { statusCode: 503 });
};

/** Makes the store the first time (some seconds), then only wakes it. The password's hash goes along, so the same email and password work in the panel and the owner app. */
const open = (a) => ask('/open', {
  code: a.trialCode, name: a.name, laundry: a.laundry, country: a.country, region: a.region, email: a.email, phone: a.phone, passwordHash: a.password, endsAt: new Date(a.trialEndsAt).toISOString(),
}, 60000);
/** More days, blocked or opened again */
const setState = async (a) => {
  if (!enabled()) return;
  await ask('/state', { code: a.trialCode, endsAt: new Date(a.trialEndsAt).toISOString(), active: a.isActive }, 10000);
};

/**
 * The demo store (Company Code DEMO), which we show to laundries: 'state', 'open' (a pass that signs in once) or 'reset',
 * which makes it anew with sample orders of the last weeks. A reset goes on after the answer: ask for the state until
 * `making` is false.
 * 'visit' is for the website's visitors: a store of the same kind that can only be looked at, one for each country.
 */
const demo = (what, country) => {
  if (!enabled()) throw Object.assign(new Error('The demo store is not set up on this server (TRIALS_URL and TRIALS_TOKEN)'), { statusCode: 404 });
  return ask('/demo', { do: what, country }, 60000);
};

/** Clients' stores: 'list', 'create' (goes on after the answer, about half a minute), 'switch' on or off, 'password' of the owner */
const stores = (what, body = {}) => {
  if (!enabled()) throw Object.assign(new Error('Stores can’t be made on this server yet (TRIALS_URL and TRIALS_TOKEN)'), { statusCode: 404 });
  return ask('/stores', { do: what, ...body }, 30000, true);
};

module.exports = { stores, demo, enabled, supports, newCode, open, setState };
