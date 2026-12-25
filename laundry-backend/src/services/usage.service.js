const { Op, fn, col, literal } = require('sequelize');
const { AuthAuditLog, IntegrationSetting } = require('../models/billing.model');
const { countryOf } = require('../config/countries');

/**
 * What a store uses that costs us, or that we only want to see: login codes by SMS, and how often its staff opened a
 * customer's WhatsApp from an order (those messages go from the store's own phone and cost nothing; whether they were
 * sent is not known). Counted from auth_audit_logs, by the calendar months of the store's country.
 */
const WHATSAPP = { action: 'whatsapp_open', outcome: 'opened' };
const EMAIL = 'website_email'; // the codes our own website sends by email
const REAL_SMS = { action: 'otp_send', outcome: 'sent', provider: { [Op.notIn]: ['static', 'console'] } };

/** The first moments of today, this month and last month */
const starts = (offset, now = Date.now()) => {
  const l = new Date(now + offset * 60000);
  const at = (y, m, d) => new Date(Date.UTC(y, m, d) - offset * 60000);
  return { today: at(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate()), month: at(l.getUTCFullYear(), l.getUTCMonth(), 1), last: at(l.getUTCFullYear(), l.getUTCMonth() - 1, 1) };
};
const NONE = { today: 0, month: 0, lastMonth: 0 };

/** { today, month, lastMonth } of the rows that match; with `by`, a Map of them for each value of that column */
const count = async (where, offset, by) => {
  const { today, month, last } = starts(offset);
  const since = (from) => fn('SUM', literal(`CASE WHEN created_at >= '${from.toISOString()}' THEN 1 ELSE 0 END`));
  const rows = await AuthAuditLog.findAll({
    attributes: [...(by ? [by] : []), [since(today), 'today'], [since(month), 'month'], [fn('COUNT', col('id')), 'all']],
    where: { ...where, created_at: { [Op.gte]: last } }, ...(by && { group: [by] }), raw: true,
  });
  const read = (r) => ({ today: Number(r?.today || 0), month: Number(r?.month || 0), lastMonth: Number(r?.all || 0) - Number(r?.month || 0) });
  return by ? new Map(rows.map((r) => [r[by], read(r)])) : read(rows[0]);
};

/** This server's own store */
const ofStore = async (country) => {
  const { offset } = countryOf(country);
  const [sms, whatsapp] = await Promise.all([count(REAL_SMS, offset), count(WHATSAPP, offset)]);
  return { sms, whatsapp };
};

const whatsappOpened = (userId) => AuthAuditLog.create({ ...WHATSAPP, userId });
/** Never in the way of the email itself */
const emailSent = (outcome) => AuthAuditLog.create({ action: EMAIL, outcome, provider: 'email' }).catch(() => null);

// ===== On our own server: every store together =====

const PRICES = 'usage_prices'; // a row of integration_settings, without secrets
const prices = async () => {
  const c = (await IntegrationSetting.findOne({ where: { provider: PRICES } }))?.config || {};
  return { IN: c.IN ?? null, abroad: c.abroad ?? null };
};
/** What one SMS costs us, in rupees, in India and elsewhere. Empty: no cost is shown. */
const savePrices = async (body = {}, actorId) => {
  const read = (v, where) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (typeof v === 'boolean' || !Number.isFinite(n) || n < 0 || n > 100) throw Object.assign(new Error(`Enter the price of one SMS ${where}, from 0 to 100 rupees`), { statusCode: 422 });
    return Math.round(n * 10000) / 10000;
  };
  const config = { IN: read(body.IN, 'in India'), abroad: read(body.abroad, 'outside India') };
  const [row] = await IntegrationSetting.findOrCreate({ where: { provider: PRICES }, defaults: { provider: PRICES, config } });
  await row.update({ config, updatedBy: actorId });
  return config;
};

/** { sms: { CODE: counts }, own, emails, prices }: SMS we sent for each store, for this server's own store, and our website's emails */
const ofAll = async () => {
  const { offset } = countryOf('IN'); // one calendar for all: ours
  const [byStore, own, emails, price] = await Promise.all([
    count({ action: 'store_sms', outcome: 'sent' }, offset, 'ip'), count(REAL_SMS, offset), count({ action: EMAIL, outcome: 'sent' }, offset), prices(),
  ]);
  return { sms: Object.fromEntries([...byStore].map(([ip, n]) => [String(ip).replace(/^store:/, ''), n])), own, emails, prices: price };
};

module.exports = { NONE, starts, ofStore, ofAll, whatsappOpened, emailSent, savePrices };
