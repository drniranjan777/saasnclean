const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const { sequelize } = require('../config/db');
const env = require('../config/env');
const logger = require('../utils/logger');
const { WebsiteAccount, WebsitePending, WebsiteSession } = require('../models/website.model');
const { WEBSITE_COUNTRIES, EMIRATES, fullPhone } = require('../config/website-countries');
const storeAccount = require('./store-account.service');
const website = require('./website.service');
const mail = require('./website-mail.service');
const trials = require('./trial-stores.service');

/**
 * Laundries that sign up on our website: an email code, then a 7-day trial in a store of its own on
 * stores.ncleanpos.com (trial-stores.service.js). Where trial stores are not set up, or the panel doesn't know the
 * country yet, the trial is the small workspace on the website.
 * The store they pay for is made by us (scripts/new-client.js); its Company Code is then put on the account in the
 * Super Admin, and the website opens that one.
 */
const DAY = 24 * 60 * 60 * 1000;
const TRIAL_DAYS = 7;
const CODE_MS = 15 * 60 * 1000;
const RESEND_MS = 45 * 1000;
const MAX_TRIES = 5;
const MAX_SENDS = 5;
const SESSION_DAYS = 30;
const { problem } = website;

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const codeHash = (id, code) => crypto.createHmac('sha256', env.JWT_SECRET).update(`website-code.${id}.${code}`).digest('hex');
const newCode = () => String(crypto.randomInt(0, 1e6)).padStart(6, '0');
const isId = (id) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(id));

const text = (value, label, max, min = 1) => {
  const t = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (t.length < min) throw problem(422, `Enter ${label}`);
  if (t.length > max) throw problem(422, `${label[0].toUpperCase()}${label.slice(1)} is too long`);
  return t;
};
const emailOf = (value) => {
  const e = String(value || '').trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@<>"',;:\\]+@[^\s@<>"',;:\\]+\.[^\s@<>"',;:\\]{2,}$/.test(e)) throw problem(422, 'Enter a valid email address');
  return e;
};
const passwordOf = (value) => {
  const p = typeof value === 'string' ? value : '';
  if (p.length < 8) throw problem(422, 'The password needs at least 8 characters');
  if (Buffer.byteLength(p) > 72) throw problem(422, 'The password is too long'); // bcrypt reads no more than 72 bytes
  return p;
};
const placeOf = (body) => {
  const country = String(body.country || '');
  if (!Object.hasOwn(WEBSITE_COUNTRIES, country)) throw problem(422, 'Choose your country');
  const region = country === 'AE' && body.region ? String(body.region) : null;
  if (region && !EMIRATES.includes(region)) throw problem(422, 'Choose your Emirate');
  const phone = fullPhone(country, body.phone);
  if (!phone) throw problem(422, `Enter a valid mobile number for ${WEBSITE_COUNTRIES[country].name}`);
  return { country, region, phone };
};
const languageOf = (v) => (v === 'ar' ? 'ar' : 'en');

// ===== Codes by email =====

const startPending = async (purpose, email, data, language, id = crypto.randomUUID()) => {
  await WebsitePending.destroy({ where: { expiresAt: { [Op.lt]: new Date(Date.now() - DAY) } } });
  // However many addresses ask: a few codes an hour for one inbox
  const recent = await WebsitePending.sum('sends', { where: { email, created_at: { [Op.gt]: new Date(Date.now() - 60 * 60 * 1000) } } });
  if (recent >= 8) throw problem(429, 'Too many codes were sent to this email. Please try again in an hour.');
  const code = newCode(); const now = new Date();
  await WebsitePending.create({ id, purpose, email, data: { ...data, language }, codeHash: codeHash(id, code), sentAt: now, expiresAt: new Date(now.getTime() + CODE_MS) });
  try { await mail.sendCode({ to: email, code, purpose, language }); } catch (e) { await WebsitePending.destroy({ where: { id } }); throw e; }
  return { id, email };
};

/** The waiting row when the code is right. Wrong ones are counted, so a code can't be guessed. The caller holds `t`. */
const takeCode = async (id, code, purpose, t) => {
  const row = isId(id) ? await WebsitePending.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE }) : null;
  if (!row || row.purpose !== purpose || row.expiresAt < new Date() || row.tries >= MAX_TRIES) return { error: problem(410, 'This code has expired. Please ask for a new one.') };
  const right = Buffer.from(row.codeHash); const given = Buffer.from(codeHash(id, String(code || '')));
  if (crypto.timingSafeEqual(right, given)) return { row };
  row.tries += 1;
  await row.save({ transaction: t });
  return { error: problem(422, row.tries >= MAX_TRIES ? 'Too many wrong codes. Please ask for a new one.' : 'That code is not right. Please check it and try again.') };
};

/** Off unless WEBSITE_TRIALS=1: laundries book a demo, and we open a store for those who buy. Accounts already made keep working. */
const signUp = async (body = {}) => {
  if (process.env.WEBSITE_TRIALS !== '1') throw problem(410, 'Free trials are closed. Please book a demo.');
  const email = emailOf(body.email);
  const data = { name: text(body.name, 'your name', 100), laundry: text(body.laundry, 'your laundry’s name', 120), ...placeOf(body) };
  const password = passwordOf(body.password);
  if (body.terms !== true) throw problem(422, 'Please agree to the terms to start the trial');
  if (await WebsiteAccount.count({ where: { email } })) throw problem(409, 'This email already has an account. Please log in.');
  return startPending('signup', email, { ...data, password: await bcrypt.hash(password, 11) }, languageOf(body.language));
};

const resend = async (id) => {
  const row = isId(id) ? await WebsitePending.findByPk(id) : null;
  // A password change for an email we don't know was answered like any other: so is this
  if (!row) return;
  if (row.sends >= MAX_SENDS) throw problem(429, 'Too many codes were sent. Please start again later.');
  if (Date.now() - row.sentAt.getTime() < RESEND_MS) throw problem(429, 'A code was just sent. Please wait a minute before asking for another.');
  const code = newCode(); const now = new Date();
  await row.update({ codeHash: codeHash(row.id, code), tries: 0, sends: row.sends + 1, sentAt: now, expiresAt: new Date(now.getTime() + CODE_MS) });
  await mail.sendCode({ to: row.email, code, purpose: row.purpose, language: row.data.language });
};

const verify = async (id, code) => {
  // A wrong code is counted, so its transaction must be kept: the error is thrown after it
  const done = await sequelize.transaction(async (t) => {
    const { row, error } = await takeCode(id, code, 'signup', t);
    if (error) return { error };
    if (await WebsiteAccount.count({ where: { email: row.email }, transaction: t })) return { error: problem(409, 'This email already has an account. Please log in.') };
    const account = await WebsiteAccount.create({ ...row.data, email: row.email, trialEndsAt: new Date(Date.now() + TRIAL_DAYS * DAY), lastLoginAt: new Date() }, { transaction: t });
    await WebsitePending.destroy({ where: { email: row.email }, transaction: t });
    return { account };
  });
  if (done.error) throw done.error;
  const a = done.account;
  website.readSettings().then((s) => mail.tellUs(s.contact.email, `New trial: ${a.laundry}`, `${a.name}, ${a.laundry}\n${[a.region, WEBSITE_COUNTRIES[a.country].name].filter(Boolean).join(', ')}\n${a.phone}\n${a.email}`)).catch(() => {});
  return a;
};

// ===== Signing in =====

const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(12).toString('hex'), 11);
const logIn = async (body = {}) => {
  const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
  const account = await WebsiteAccount.findOne({ where: { email } });
  const ok = await bcrypt.compare(String(body.password || ''), account?.password || DUMMY_HASH);
  if (!account || !ok) throw problem(401, 'The email or password is not right');
  if (!account.isActive) throw problem(403, 'This account is switched off. Please contact support.');
  await account.update({ lastLoginAt: new Date() });
  return account;
};
const openSession = async (accountId) => {
  await WebsiteSession.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } });
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY);
  await WebsiteSession.create({ tokenHash: sha(token), accountId, expiresAt });
  return { token, expiresAt };
};
const closeSession = (token) => WebsiteSession.destroy({ where: { tokenHash: sha(token) } });
const accountOf = async (token) => {
  if (!token) return null;
  const session = await WebsiteSession.findByPk(sha(token));
  if (!session || session.expiresAt < new Date()) return null;
  const account = await WebsiteAccount.findByPk(session.accountId);
  return account?.isActive ? account : null;
};

const askReset = async (body = {}) => {
  const email = emailOf(body.email);
  if (!mail.configured() && env.NODE_ENV === 'production') throw problem(503, 'We can’t send emails right now. Please try again later.');
  // The same answer, as fast, for an email we don't know: nobody can ask who has an account. So a failure is only logged.
  const id = crypto.randomUUID();
  (async () => {
    if (await WebsiteAccount.count({ where: { email } })) await startPending('reset', email, {}, languageOf(body.language), id);
  })().catch((e) => logger.error(`Website password code: ${e.message}`));
  return { id, email };
};
const resetPassword = async ({ id, code, password } = {}) => {
  const hash = await bcrypt.hash(passwordOf(password), 11);
  const done = await sequelize.transaction(async (t) => {
    const { row, error } = await takeCode(id, code, 'reset', t);
    if (error) return { error };
    const account = await WebsiteAccount.findOne({ where: { email: row.email }, transaction: t });
    if (!account) return { error: problem(410, 'This code has expired. Please ask for a new one.') };
    await account.update({ password: hash }, { transaction: t });
    await WebsiteSession.destroy({ where: { accountId: account.id }, transaction: t });
    await WebsitePending.destroy({ where: { email: row.email, purpose: 'reset' }, transaction: t });
    return { account };
  });
  if (done.error) throw done.error;
  if (!done.account.isActive) throw problem(403, 'This account is switched off. Please contact support.');
  return done.account;
};

// ===== The trial's workspace =====

const STAGES = 5; // New, Picked up, Washing, Ready, Delivered
const list = (value, max, label) => {
  if (value == null) return [];
  if (!Array.isArray(value)) throw problem(422, `${label}: must be a list`);
  if (value.length > max) throw problem(422, `The trial holds up to ${max} ${label}`);
  return value;
};
const short = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const amount = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 1e6 ? Math.round(n * 100) / 100 : 0; };
const whole = (v, min, max) => Math.min(max, Math.max(min, Math.round(Number(v)) || min));
const cleanWorkspace = (w = {}) => ({
  prices: list(w.prices, 60, 'prices').map((p) => ({ name: short(p?.name, 60), price: amount(p?.price) })).filter((p) => p.name),
  partners: list(w.partners, 10, 'delivery partners').map((p) => ({ name: short(p?.name, 60), phone: short(p?.phone, 25) })).filter((p) => p.name),
  orders: list(w.orders, 100, 'orders').map((o) => ({
    id: short(o?.id, 12), customer: short(o?.customer, 60), phone: short(o?.phone, 25), place: short(o?.place, 120), slot: short(o?.slot, 60), partner: short(o?.partner, 60),
    stage: whole(o?.stage, 0, STAGES - 1), at: Number.isFinite(Date.parse(o?.at)) ? new Date(o.at).toISOString() : new Date().toISOString(),
    items: list(o?.items, 20, 'garments').map((i) => ({ name: short(i?.name, 60), qty: whole(i?.qty, 1, 999), price: amount(i?.price) })).filter((i) => i.name),
  })).filter((o) => o.id && o.items.length),
  shared: w.shared === true,
  next: whole(w.next, 1001, 999999),
});

const view = async (a) => {
  const country = WEBSITE_COUNTRIES[a.country];
  const plans = await storeAccount.listPlans(a.country);
  const now = Date.now(); const end = new Date(a.trialEndsAt).getTime();
  const money = require('../config/countries').COUNTRIES[a.country];
  return {
    id: a.id, name: a.name, laundry: a.laundry, email: a.email, phone: a.phone, country: a.country, countryName: country.name, region: a.region, language: a.language,
    trial: { endsAt: a.trialEndsAt, ended: end <= now, daysLeft: Math.max(0, Math.ceil((end - now) / DAY)) },
    companyCode: a.companyCode, trialCode: a.trialCode, storeOpens: opensStore(a), planAsked: a.planAsked, symbol: money ? money.symbol : '',
    plans: plans.map((p) => ({ period: p.period, label: p.label, price: p.price, tax: p.tax, taxPercent: p.taxPercent, taxName: p.taxName, total: p.total, symbol: p.symbol, description: p.description })),
    workspace: cleanWorkspace(a.workspace),
  };
};

const panelLogin = async () => `${process.env.STORE_PANEL_URL || (await website.readSettings()).contact.storePanel || 'https://stores.ncleanpos.com'}/login`;
/** Can "Open my store" work for this account? */
const opensStore = (a) => !!a.companyCode || (trials.enabled() && trials.supports(a.country) && new Date(a.trialEndsAt) > new Date());
/** The address that opens the laundry's store: the one it pays for, else its trial store, already signed in */
const openStore = async (a) => {
  const login = await panelLogin();
  if (a.companyCode) return `${login}?code=${encodeURIComponent(a.companyCode)}`;
  if (new Date(a.trialEndsAt) <= new Date()) throw problem(402, 'Your trial has ended. Your data is kept: choose a plan to go on.');
  if (!opensStore(a)) throw problem(404, 'A store can’t be opened for this account');
  if (!a.trialCode) {
    // Two tabs at once: only the first one's code is kept
    await WebsiteAccount.update({ trialCode: trials.newCode() }, { where: { id: a.id, trialCode: null } });
    await a.reload();
  }
  const { ticket } = await trials.open(a);
  // The pass is after #: browsers keep that part to themselves, so it is in no server's log
  return `${login}?code=${a.trialCode}&lang=${a.language}#ticket=${ticket}`;
};
const saveWorkspace = async (a, workspace) => {
  if (new Date(a.trialEndsAt) <= new Date()) throw problem(402, 'Your trial has ended. Your data is kept: choose a plan to go on.');
  await a.update({ workspace: cleanWorkspace(workspace) });
};
const saveProfile = async (a, body = {}) => {
  await a.update({ name: text(body.name, 'your name', 100), laundry: text(body.laundry, 'your laundry’s name', 120), ...placeOf({ country: a.country, region: body.region ?? a.region, phone: body.phone }) });
};
const changePassword = async (a, { current, password } = {}, token) => {
  if (!(await bcrypt.compare(String(current || ''), a.password))) throw problem(422, 'Your current password is not right');
  await a.update({ password: await bcrypt.hash(passwordOf(password), 11) });
  await WebsiteSession.destroy({ where: { accountId: a.id, tokenHash: { [Op.ne]: sha(token) } } }); // other devices
};
const askPlan = async (a, period) => {
  if (!['monthly', 'yearly', 'talk'].includes(period)) throw problem(422, 'Choose the monthly or the yearly plan');
  await a.update({ planAsked: period, planAskedAt: new Date() });
  website.readSettings().then((s) => mail.tellUs(s.contact.email, `Plan asked: ${a.laundry}`, `${a.name}, ${a.laundry} asks for: ${period}\n${a.phone}\n${a.email}`)).catch(() => {});
};

// ===== For the Super Admin =====

const adminView = (a) => ({
  id: a.id, name: a.name, laundry: a.laundry, email: a.email, phone: a.phone, country: a.country, countryName: WEBSITE_COUNTRIES[a.country]?.name || a.country, region: a.region, language: a.language,
  signedUpAt: a.created_at, lastLoginAt: a.lastLoginAt, trialEndsAt: a.trialEndsAt, companyCode: a.companyCode || '', trialCode: a.trialCode || '', planAsked: a.planAsked, planAskedAt: a.planAskedAt, note: a.note || '', isActive: a.isActive, orders: a.workspace?.orders?.length || 0,
});
const listAccounts = async ({ search = '', page = 1 } = {}) => {
  const like = `%${String(search).trim().replace(/[\\%_]/g, '\\$&')}%`;
  const where = String(search).trim() ? { [Op.or]: ['name', 'laundry', 'email', 'phone', 'companyCode', 'trialCode'].map((k) => ({ [k]: { [Op.iLike]: like } })) } : {};
  const limit = 25; const at = Math.max(1, Number(page) || 1);
  const { rows, count } = await WebsiteAccount.findAndCountAll({ where, order: [['created_at', 'DESC']], limit, offset: (at - 1) * limit });
  return { accounts: rows.map(adminView), total: count, page: at, pages: Math.max(1, Math.ceil(count / limit)) };
};
const updateAccount = async (id, body = {}) => {
  const a = isId(id) ? await WebsiteAccount.findByPk(id) : null;
  if (!a) throw problem(404, 'Sign-up not found');
  if (body.companyCode !== undefined) {
    const code = String(body.companyCode || '').trim().toUpperCase();
    if (code && !/^[A-Z0-9]{3,20}$/.test(code)) throw problem(422, 'A Company Code is 3 to 20 letters and digits');
    a.companyCode = code || null;
  }
  if (body.note !== undefined) a.note = String(body.note || '').slice(0, 2000);
  if (body.addDays !== undefined) {
    const days = Number(body.addDays);
    if (!Number.isInteger(days) || days < 1 || days > 90) throw problem(422, 'Add 1 to 90 days');
    a.trialEndsAt = new Date(Math.max(Date.now(), new Date(a.trialEndsAt).getTime()) + days * DAY);
  }
  if (typeof body.isActive === 'boolean') a.isActive = body.isActive;
  await a.save();
  if (!a.isActive) await WebsiteSession.destroy({ where: { accountId: a.id } });
  // More days also reach the store at its owner's next visit from the website; a block has to reach it now
  if (a.trialCode && (body.addDays !== undefined || body.isActive !== undefined)) await trials.setState(a).catch((e) => { if (!a.isActive) throw problem(503, 'Blocked on the website, but the trial store could not be reached. Try once more.'); logger.error(e.message); });
  return adminView(a);
};

module.exports = { emailOf, startPending, takeCode, text, placeOf, languageOf, isId, panelLogin, openStore, signUp, resend, verify, logIn, openSession, closeSession, accountOf, askReset, resetPassword, view, saveWorkspace, saveProfile, changePassword, askPlan, listAccounts, updateAccount };
