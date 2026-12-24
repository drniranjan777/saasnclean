const crypto = require('crypto');
const { COUNTRIES } = require('../config/countries');
const logger = require('../utils/logger');

/** Trial stores, made and run by laundry-trials on this machine (TRIALS_URL, TRIALS_TOKEN in .env) */
const enabled = () => !!(process.env.TRIALS_URL && process.env.TRIALS_TOKEN);
const supports = (country) => Object.hasOwn(COUNTRIES, country);

// T and 8 more; without 0/O and 1/I, which are mixed up when typed
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => `T${Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')}`;

const ask = async (path, body, timeout) => {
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

module.exports = { enabled, supports, newCode, open, setState };
