const { Op, literal } = require('sequelize');
const { sequelize } = require('../config/db');
const { WebsiteDemo } = require('../models/website.model');
const { WEBSITE_COUNTRIES } = require('../config/website-countries');
const { text, placeOf, languageOf, isId } = require('./website-account.service');
const website = require('./website.service');
const mail = require('./website-mail.service');

/** "Book a demo" on our website, and the list our team works through in the Super Admin */
const { problem } = website;

// The website has the same keys, in English and Arabic (websites/src/lib/text.js)
const CHOICES = {
  stores: { 1: '1 store', '2-3': '2 to 3 stores', '4-10': '4 to 10 stores', '10+': 'More than 10 stores' },
  orders: { '0-20': 'Up to 20 orders a day', '20-50': '20 to 50 orders a day', '50-100': '50 to 100 orders a day', '100+': 'More than 100 orders a day' },
  starts: { now: 'Wants to start this month', quarter: 'In 1 to 3 months', later: 'Only looking for now' },
};
const STATUSES = ['new', 'called', 'demo', 'won', 'lost'];

const ask = async (body = {}) => {
  // A field no person sees: only a robot fills it. It is told nothing.
  if (body.website) return;
  const { country, region, phone } = placeOf(body);
  const data = {
    name: text(body.name, 'your name', 100), laundry: text(body.laundry, 'your laundry’s name', 120), country, phone,
    city: country === 'AE' ? region || text('', 'your Emirate', 80) : text(body.city, 'your city', 80), language: languageOf(body.language),
  };
  for (const [key, message] of [['stores', 'Choose how many stores you have'], ['orders', 'Choose how many orders you get in a day'], ['starts', 'Choose when you want to start']]) {
    if (!Object.hasOwn(CHOICES[key], String(body[key]))) throw problem(422, message);
    data[key] = String(body[key]);
  }
  // Sent twice, or corrected, before we called: one line in the list
  const old = await WebsiteDemo.findOne({ where: { phone, status: 'new' } });
  if (old) { await old.update(data); return; }
  const d = await WebsiteDemo.create(data);
  website.readSettings().then((s) => mail.tellUs(s.contact.email, `Demo request: ${d.laundry}`, [
    `${d.name}, ${d.laundry}`, `${d.city}, ${WEBSITE_COUNTRIES[d.country].name}`, d.phone, '', CHOICES.stores[d.stores], CHOICES.orders[d.orders], CHOICES.starts[d.starts],
  ].join('\n'))).catch(() => {});
};

const adminView = (d) => ({
  id: d.id, name: d.name, laundry: d.laundry, city: d.city, countryName: WEBSITE_COUNTRIES[d.country]?.name || d.country, phone: d.phone, language: d.language,
  stores: CHOICES.stores[d.stores], orders: CHOICES.orders[d.orders], starts: d.starts, startsText: CHOICES.starts[d.starts],
  status: d.status, statusAt: d.statusAt, note: d.note || '', askedAt: d.created_at,
});
const list = async ({ search = '', status = '', page = 1 } = {}) => {
  const like = `%${String(search).trim().replace(/[\\%_]/g, '\\$&')}%`;
  const found = String(search).trim() ? { [Op.or]: ['name', 'laundry', 'phone', 'city'].map((k) => ({ [k]: { [Op.iLike]: like } })) } : {};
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

module.exports = { ask, list, update, remove };
