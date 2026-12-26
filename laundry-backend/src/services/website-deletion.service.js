const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize } = require('../config/db');
const { WebsiteDeletion } = require('../models/website.model');
const { WEBSITE_COUNTRIES } = require('../config/website-countries');
const { emailOf, text, placeOf, languageOf, isId } = require('./website-account.service');
const website = require('./website.service');
const mail = require('./website-mail.service');

/**
 * Account deletion, asked for on our website (the address Google Play asks for). The form can be filled in by anyone, so
 * nothing is deleted by it: our team first checks on the phone number of the account that its owner asked.
 */
const { problem } = website;

const WHAT = { account: 'The account and its data', data: 'Only some data' };
const STATUSES = ['new', 'checking', 'done', 'refused'];
const OPEN = ['new', 'checking'];
const DAYS = 30; // what the page promises

const ask = async (body = {}) => {
  if (body.website) return { id: crypto.randomUUID() }; // a field no person sees: only a robot fills it
  const data = { app: text(body.app, 'the app you use', 80), name: text(body.name, 'your name', 100), laundry: text(body.laundry, 'your laundry’s name', 120) };
  const { country, phone } = placeOf(body);
  if (!Object.hasOwn(WHAT, String(body.what))) throw problem(422, 'Choose what we should delete');
  const details = String(typeof body.details === 'string' ? body.details : '').trim().slice(0, 1000);
  if (body.what === 'data' && !details) throw problem(422, 'Tell us which data to delete');
  Object.assign(data, { country, phone, what: body.what, details: details || null, email: String(body.email || '').trim() ? emailOf(body.email) : null, language: languageOf(body.language) });
  // Sent twice: one line. One we are already checking is not changed by a later form.
  const old = await WebsiteDeletion.findOne({ where: { phone, app: data.app, laundry: data.laundry, status: { [Op.in]: OPEN } } });
  if (old) {
    if (old.status === 'new') await old.update(data);
    return { id: old.id };
  }
  const d = await WebsiteDeletion.create(data);
  website.readSettings().then((s) => mail.tellUs(s.contact.email, `Account deletion: ${d.name}`, [d.app, d.laundry, d.name, d.phone, d.email, '', WHAT[d.what], d.details].filter((l) => l !== null).join('\n'))).catch(() => {});
  return { id: d.id };
};

const adminView = (d) => ({
  id: d.id, app: d.app, what: d.what, whatText: WHAT[d.what], name: d.name, laundry: d.laundry, countryName: WEBSITE_COUNTRIES[d.country]?.name || d.country, phone: d.phone, email: d.email || '', details: d.details || '', language: d.language,
  status: d.status, statusAt: d.statusAt, note: d.note || '', askedAt: d.created_at, dueAt: OPEN.includes(d.status) ? new Date(new Date(d.created_at).getTime() + DAYS * 86400000) : null,
});
const list = async ({ search = '', status = '', page = 1 } = {}) => {
  const like = `%${String(search).trim().replace(/[\\%_]/g, '\\$&')}%`;
  const found = String(search).trim() ? { [Op.or]: ['name', 'laundry', 'phone', 'email', 'app'].map((k) => ({ [k]: { [Op.iLike]: like } })) } : {};
  const where = STATUSES.includes(status) ? { ...found, status } : found;
  const limit = 25; const at = Math.max(1, Math.floor(Number(page)) || 1);
  const [{ rows, count }, groups] = await Promise.all([
    // Still to do: the oldest first, its time ends first
    WebsiteDeletion.findAndCountAll({ where, order: [['created_at', OPEN.includes(status) ? 'ASC' : 'DESC']], limit, offset: (at - 1) * limit }),
    WebsiteDeletion.findAll({ where: found, attributes: ['status', [sequelize.fn('COUNT', '*'), 'n']], group: ['status'], raw: true }),
  ]);
  return { requests: rows.map(adminView), counts: Object.fromEntries(STATUSES.map((s) => [s, Number(groups.find((g) => g.status === s)?.n || 0)])), page: at, pages: Math.max(1, Math.ceil(count / limit)) };
};
const find = async (id) => {
  const d = isId(id) ? await WebsiteDeletion.findByPk(id) : null;
  if (!d) throw problem(404, 'Request not found');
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
