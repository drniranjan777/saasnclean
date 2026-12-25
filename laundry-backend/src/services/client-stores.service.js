const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/user.model');
const { WebsiteDemo } = require('../models/website.model');
const { COUNTRIES } = require('../config/countries');
const { emailOf, text, placeOf, isId, panelLogin } = require('./website-account.service');
const { fullPhone } = require('../config/website-countries');
const { problem } = require('./website.service');
const trials = require('./trial-stores.service');
const { smsFor } = require('./integration.service');

/**
 * Super Admin → Website → Stores: a paying laundry's own store, made from one form. laundry-trials makes and runs it on
 * this machine. The owner's password is told once, in the answer, and kept nowhere: later only a new one can be made.
 */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // none that are mixed up when typed
const newPassword = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')).join('-');
const codeOf = (value) => {
  const code = String(value || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{3,20}$/.test(code)) throw problem(422, 'The Company Code is 3 to 20 letters and digits, e.g. FRESHWASH');
  if (/^(T[A-Z0-9]{8}|DEMO.*)$/.test(code)) throw problem(422, 'This Company Code is kept for demos and trials (DEMO…, or 9 letters starting with T). Add or remove a letter.');
  return code;
};

const list = async () => {
  if (!trials.enabled()) return { ready: false };
  return { ready: true, login: await panelLogin(), noSms: Object.keys(COUNTRIES).filter((c) => !smsFor(c).provider), // our own SMS is not switched on for stores in these
    countries: Object.entries(COUNTRIES).map(([code, c]) => ({ code, name: c.name, dial: c.phone.dial, regions: code === 'AE' ? c.regions : null })), ...(await trials.stores('list')) };
};

const create = async (body = {}, me) => {
  const code = codeOf(body.code);
  const laundry = text(body.laundry, 'the store’s name', 120);
  if (!Object.hasOwn(COUNTRIES, String(body.country))) throw problem(422, 'Choose the country');
  const name = text(body.name, 'the owner’s name', 100);
  const email = emailOf(body.email);
  const { country, region, phone } = placeOf(body);
  if (country === 'AE' && !region) throw problem(422, 'Choose the Emirate');
  const city = country === 'AE' ? region : text(body.city, 'the city', 80);
  // What the store's customers see in its app; the owner's when left empty
  const supportEmail = body.supportEmail ? emailOf(body.supportEmail) : email;
  const supportPhone = body.supportPhone ? fullPhone(country, body.supportPhone) : phone;
  if (!supportPhone) throw problem(422, 'Enter a valid support mobile number');
  const boss = await User.findByPk(me.id, { attributes: ['email', 'password'] });
  if (boss.email.toLowerCase() === email) throw problem(422, 'This is your own Super Admin email. Enter the owner’s email.');
  const password = newPassword();
  await trials.stores('create', {
    code, laundry, country, region: city, phone: supportPhone, email: supportEmail,
    owner: { name, email, phone, passwordHash: await bcrypt.hash(password, 12) }, boss: { email: boss.email, passwordHash: boss.password },
  });
  if (isId(body.demoId)) await WebsiteDemo.update({ status: 'won', statusAt: new Date() }, { where: { id: body.demoId } });
  return { code, email, password };
};

const switchStore = (code, active) => {
  if (typeof active !== 'boolean') throw problem(422, 'On or off?');
  return trials.stores('switch', { code: codeOf(code), active });
};
/** A pass into the store's Super Admin, for our own: no second password */
const open = async (code) => {
  const { ticket } = await trials.stores('open', { code: codeOf(code) });
  return { code: codeOf(code), ticket };
};
const resetPassword = async (code) => {
  const password = newPassword();
  const { email } = await trials.stores('password', { code: codeOf(code), passwordHash: await bcrypt.hash(password, 12) });
  return { code: codeOf(code), email, password };
};

module.exports = { list, create, open, switchStore, resetPassword };
