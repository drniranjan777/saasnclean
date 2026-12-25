const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { Op, literal } = require('sequelize');
const env = require('../config/env');
const { sequelize } = require('../config/db');
const { WebsiteDemo, WebsitePending } = require('../models/website.model');
const { WEBSITE_COUNTRIES } = require('../config/website-countries');
const { emailOf, startPending, takeCode, text, placeOf, languageOf, isId, panelLogin } = require('./website-account.service');
const website = require('./website.service');
const mail = require('./website-mail.service');
const trials = require('./trial-stores.service');

/**
 * The demo on our website: a laundry tells who it is, confirms its email with a code, and the demo store opens (one that
 * can only be looked at, laundry-trials). Our team works through the confirmed ones in the Super Admin and calls them.
 */
const { problem } = website;

// The website has the same keys, in English and Arabic (websites/src/lib/text.js)
const CHOICES = {
  stores: { 1: '1 store', '2-3': '2 to 3 stores', '4-10': '4 to 10 stores', '10+': 'More than 10 stores' },
  orders: { '0-20': 'Up to 20 orders a day', '20-50': '20 to 50 orders a day', '50-100': '50 to 100 orders a day', '100+': 'More than 100 orders a day' },
  starts: { now: 'Wants to start this month', quarter: 'In 1 to 3 months', later: 'Only looking for now' },
};
const STATUSES = ['new', 'called', 'demo', 'won', 'lost'];

/** Everything on the form is needed. Sends the code; nothing is in our list before it is confirmed. */
const ask = async (body = {}) => {
  // A field no person sees: only a robot fills it. It gets an answer like any other, and no email goes out.
  if (body.website) return { id: crypto.randomUUID(), email: String(body.email || '').slice(0, 254) };
  const data = { name: text(body.name, 'your name', 100), laundry: text(body.laundry, 'your laundry’s name', 120) };
  const email = emailOf(body.email);
  const { country, region, phone } = placeOf(body);
  Object.assign(data, { country, phone, city: country === 'AE' ? region : text(body.city, 'your city', 80) });
  if (!data.city) throw problem(422, 'Choose your Emirate');
  for (const [key, message] of [['stores', 'Choose how many stores you have'], ['orders', 'Choose how many orders you get in a day'], ['starts', 'Choose when you want to start']]) {
    if (!Object.hasOwn(CHOICES[key], String(body[key]))) throw problem(422, message);
    data[key] = String(body[key]);
  }
  return startPending('demo', email, data, languageOf(body.language));
};

// What the visitor holds after the code: it opens the demo for an hour, also a second time when the first one failed
const KEY = `${env.JWT_SECRET}.website-demo`;

const confirm = async (id, code) => {
  // A wrong code is counted, so its transaction must be kept: the error is thrown after it
  const done = await sequelize.transaction(async (t) => {
    const { row, error } = await takeCode(id, code, 'demo', t);
    if (error) return { error };
    const data = { ...row.data, email: row.email };
    await WebsitePending.destroy({ where: { email: row.email, purpose: 'demo' }, transaction: t });
    // The same person again stays one line, with our step and note; one we had lost is new again
    const old = await WebsiteDemo.findOne({ where: { email: row.email }, order: [['created_at', 'DESC']], transaction: t, lock: t.LOCK.UPDATE });
    if (!old) return { demo: await WebsiteDemo.create(data, { transaction: t }), fresh: true };
    const fresh = old.status === 'lost';
    return { demo: await old.update({ ...data, ...(fresh && { status: 'new', statusAt: new Date() }) }, { transaction: t }), fresh };
  });
  if (done.error) throw done.error;
  const d = done.demo;
  if (done.fresh) {
    website.readSettings().then((s) => mail.tellUs(s.contact.email, `Demo request: ${d.laundry}`, [
      `${d.name}, ${d.laundry}`, `${d.city}, ${WEBSITE_COUNTRIES[d.country].name}`, d.phone, d.email, '', CHOICES.stores[d.stores], CHOICES.orders[d.orders], CHOICES.starts[d.starts],
    ].join('\n'))).catch(() => {});
  }
  return { key: jwt.sign({ demo: d.id }, KEY, { algorithm: 'HS256', expiresIn: '1h' }) };
};

/** { url } that opens the demo store, signed in, or { making } while it is made: ask again in some seconds. The UAE has its own; every other country sees India's. */
const open = async (key) => {
  let id;
  try { id = jwt.verify(String(key || ''), KEY, { algorithms: ['HS256'] }).demo; } catch { throw problem(401, 'Please fill in the form again to open the demo.'); }
  const d = await WebsiteDemo.findByPk(id);
  if (!d) throw problem(401, 'Please fill in the form again to open the demo.');
  const { code, ticket, making } = await trials.demo('visit', d.country === 'AE' ? 'AE' : 'IN');
  if (making) return { making };
  await WebsiteDemo.update({ opens: literal('opens + 1'), openedAt: new Date() }, { where: { id } });
  return { url: `${await panelLogin()}?code=${code}&lang=${d.language}#ticket=${ticket}` };
};

const adminView = (d) => ({
  id: d.id, name: d.name, laundry: d.laundry, city: d.city, country: d.country, countryName: WEBSITE_COUNTRIES[d.country]?.name || d.country, phone: d.phone, email: d.email || '', opens: d.opens, openedAt: d.openedAt, language: d.language,
  stores: CHOICES.stores[d.stores], orders: CHOICES.orders[d.orders], starts: d.starts, startsText: CHOICES.starts[d.starts],
  status: d.status, statusAt: d.statusAt, note: d.note || '', askedAt: d.created_at,
});
const list = async ({ search = '', status = '', page = 1 } = {}) => {
  const like = `%${String(search).trim().replace(/[\\%_]/g, '\\$&')}%`;
  const found = String(search).trim() ? { [Op.or]: ['name', 'laundry', 'phone', 'email', 'city'].map((k) => ({ [k]: { [Op.iLike]: like } })) } : {};
  const where = STATUSES.includes(status) ? { ...found, status } : found;
  const limit = 25; const at = Math.max(1, Math.floor(Number(page)) || 1);
  // New ones: who wants to start soonest is called first
  const soonest = [literal(`CASE starts WHEN 'now' THEN 0 WHEN 'quarter' THEN 1 ELSE 2 END`), 'ASC'];
  const [{ rows, count }, groups] = await Promise.all([
    WebsiteDemo.findAndCountAll({ where, order: [...(status === 'new' ? [soonest] : []), ['created_at', 'DESC']], limit, offset: (at - 1) * limit }),
    WebsiteDemo.findAll({ where: found, attributes: ['status', [sequelize.fn('COUNT', '*'), 'n']], group: ['status'], raw: true }),
  ]);
  return { demos: rows.map(adminView), counts: Object.fromEntries(STATUSES.map((s) => [s, Number(groups.find((g) => g.status === s)?.n || 0)])), page: at, pages: Math.max(1, Math.ceil(count / limit)) };
};
const find = async (id) => {
  const d = isId(id) ? await WebsiteDemo.findByPk(id) : null;
  if (!d) throw problem(404, 'Demo request not found');
  return d;
};
const update = async (id, body = {}) => {
  const d = await find(id);
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) throw problem(422, 'Choose a step from the list');
    if (body.status !== d.status) { d.status = body.status; d.statusAt = new Date(); }
  }
  if (body.note !== undefined) d.note = String(body.note || '').slice(0, 2000);
  await d.save();
  return adminView(d);
};
const remove = async (id) => { await (await find(id)).destroy(); };

module.exports = { ask, confirm, open, list, update, remove };
