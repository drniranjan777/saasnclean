/**
 * "Forgot password" of the store panel and the owner app. No email is really sent. Runs on the database in .env (or
 * DB_NAME); what it makes is deleted afterwards.
 *
 *   npx jest tests/integration/panel-password.test.js --runInBand
 */
Object.assign(process.env, { WEBSITE_ENABLED: '1', TRIALS_TOKEN: 'our-token', STORE_PANEL_URL: 'https://panel.test', SMTP2GO_API_KEY: 'k', SMTP_FROM: 'NClean <no-reply@ncleanpos.com>', APP_NAME: 'Fresh & <Clean>' });
for (const k of ['NCLEAN_SMS_CODE', 'NCLEAN_SMS_TOKEN', 'NCLEAN_SMS_URL', 'DEMO_STORE', 'TRIAL_STORE']) delete process.env[k];
const request = require('supertest');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { JWT_SECRET } = require('../../src/config/env');
const { User } = require('../../src/models');
const { Location } = require('../../src/models/location.model');
const { AdminAuditLog } = require('../../src/models/pickup.model');
const storeSms = require('../../src/services/store-sms.service');

const run = crypto.randomBytes(4).toString('hex'); const realFetch = global.fetch;
const FIRST = 'first-pass-1'; const NEXT = 'second-pass-2';
const mailOf = (who) => `${who}-${run}@test.local`;
let sent; let ids = []; let store; let owner;
const make = async (who, role, more = {}) => {
  const u = await User.create({ name: who, email: mailOf(who), phone: `9${crypto.randomInt(100000000, 999999999)}`, role, isVerified: true, isActive: true, password: await bcrypt.hash(FIRST, 4), ...more });
  ids.push(u.id); return u;
};
const post = (path, body) => request(app).post(`/api/v1${path}`).send(body);
const forgot = (email, language) => post('/admin/password/forgot', { email, language });
const reset = (token, password = NEXT) => post('/admin/password/reset', { token, password });
const login = (who, password) => post('/admin/login', { email: mailOf(who), password });
const linkOf = (m) => new URL(m.text_body.match(/https:\S+/)[0]);
const passOf = (m) => new URLSearchParams(linkOf(m).hash.slice(1)).get('token');

beforeAll(async () => {
  store = await Location.findOne({ where: { isActive: true } });
  owner = await make('owner', 'admin');
  if (store) await make('manager', 'manager', { locationId: store.id });
  await make('off', 'admin', { isActive: false }); await make('boss', 'superadmin'); await make('customer', 'customer'); await make('driver', 'driver');
});
beforeEach(() => { sent = []; global.fetch = jest.fn(async (url, o) => { sent.push(JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({ data: { succeeded: 1 } }) }; }); });
afterAll(async () => { global.fetch = realFetch; await AdminAuditLog.destroy({ where: { actorId: ids } }); await User.destroy({ where: { id: ids } }); await sequelize.close(); });

test('the link goes to the owner, and changes the password once', async () => {
  expect((await forgot(mailOf('owner').toUpperCase())).status).toBe(200);
  expect(sent).toHaveLength(1); expect(sent[0].to).toEqual([mailOf('owner')]);
  expect(sent[0].html_body).toContain('Fresh &#38; &#60;Clean&#62;'); expect(sent[0].html_body).not.toContain('<Clean>');
  const link = linkOf(sent[0]); expect(link.origin + link.pathname + link.search).toBe('https://panel.test/reset-password?code=NCLEAN');
  const pass = passOf(sent[0]);
  expect((await reset(pass, 'short')).status).toBe(422); expect((await reset(pass, 'é'.repeat(40))).status).toBe(422); expect((await reset(pass, { a: 1 })).status).toBe(422);
  const both = await Promise.all([reset(pass), reset(pass)]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 410]);
  expect(both.find((r) => r.status === 200).body.data).toEqual({ email: mailOf('owner') });
  expect((await reset(pass, 'third-pass-3')).status).toBe(410);
  expect((await login('owner', FIRST)).status).toBe(401); expect((await login('owner', NEXT)).status).toBe(200);
  expect(await AdminAuditLog.count({ where: { action: 'staff.password_reset', entityId: owner.id } })).toBe(1);
});

test('a manager can too; nobody learns who has an account', async () => {
  if (store) { await forgot(mailOf('manager'), 'ar'); expect(sent).toHaveLength(1); expect(sent[0].html_body).toContain('dir="rtl"'); expect(linkOf(sent[0]).search).toContain('lang=ar'); sent = []; }
  const known = await forgot(mailOf('owner')); sent = [];
  for (const who of ['off', 'boss', 'customer', 'driver', 'nobody']) { const r = await forgot(mailOf(who)); expect([r.status, r.body]).toEqual([known.status, known.body]); }
  expect(sent).toHaveLength(0);
  expect((await forgot('not an email')).status).toBe(422); expect((await forgot({ x: 1 })).status).toBe(422);
});

test('only a pass of ours, not too old, for someone who may sign in', async () => {
  const u = await User.findByPk(owner.id); const key = `${JWT_SECRET}.panel-password.${u.email}.${u.password}`;
  const pass = (o = {}, k = key, use = 'panel-password') => jwt.sign({ use }, k, { subject: u.id, expiresIn: '30m', ...o });
  const old = jwt.sign({ use: 'panel-password', iat: Math.floor(Date.now() / 1000) - 3600 }, key, { subject: u.id, expiresIn: '10h' });
  for (const bad of [undefined, 'x', { a: 1 }, pass({ expiresIn: -1 }), old, pass({}, JWT_SECRET), pass({}, key, 'other'), pass({ algorithm: 'HS512' }), jwt.sign({ use: 'panel-password' }, '', { subject: u.id, algorithm: 'none' })]) expect((await reset(bad)).status).toBe(410);
  const good = pass(); await u.update({ isActive: false }); expect((await reset(good)).status).toBe(410);
  await u.update({ isActive: true, email: mailOf('moved') }); expect((await reset(good)).status).toBe(410); await u.update({ email: mailOf('owner') });
  expect((await login('owner', NEXT)).status).toBe(200);
});

test('a store’s email goes out from our server, with a link only we write', async () => {
  const body = { code: 'FRESHWASH', to: 'a@b.test', pass: 'a.b.c', store: 'Fresh', language: 'en' };
  const ask = (token, more) => request(app).post('/api/v1/store-mail/password').set('Authorization', `Bearer ${token}`).send({ ...body, ...more });
  const mine = storeSms.tokenFor('FRESHWASH');
  expect((await ask('wrong')).status).toBe(401); expect((await ask(mine, { code: 'OTHER' })).status).toBe(401);
  for (const bad of [{ to: 'a@b.test,c@d.test' }, { to: ['a@b.test'] }, { pass: 'https://bad.test' }, { pass: 'a.b.c" x' }]) expect((await ask(mine, bad)).status).toBe(422);
  expect(sent).toHaveLength(0);
  expect((await ask(mine, { link: 'https://bad.test' })).status).toBe(200);
  expect(linkOf(sent[0]).href).toBe('https://panel.test/reset-password?code=FRESHWASH#token=a.b.c');
  process.env.WEBSITE_ENABLED = '0'; expect((await ask(mine)).status).toBe(404); process.env.WEBSITE_ENABLED = '1';
});

test('in a store: through our server; an old or silent one is told, and the demo is left alone', async () => {
  Object.assign(process.env, { NCLEAN_SMS_CODE: 'FRESHWASH', NCLEAN_SMS_TOKEN: 't', NCLEAN_SMS_URL: 'https://ours.test/api/v1' });
  try {
    const asked = []; let ready = 200;
    global.fetch = jest.fn(async (url, o) => { asked.push([String(url), JSON.parse(o.body)]); return { ok: ready === 200, status: ready, json: async () => ({ data: { ready: true } }) }; });
    expect((await forgot(mailOf('owner'))).status).toBe(200);
    expect(asked[1][0]).toBe('https://ours.test/api/v1/store-mail/password'); expect(asked[1][1]).toMatchObject({ code: 'FRESHWASH', to: mailOf('owner') });
    expect((await reset(asked[1][1].pass, 'fourth-pass-4')).status).toBe(200); expect((await login('owner', 'fourth-pass-4')).status).toBe(200);
    ready = 404; const r = await forgot(mailOf('owner')); expect(r.status).toBe(503); expect(r.body.message).toMatch(/can’t send emails/);
    global.fetch = jest.fn(async () => { throw new Error('down'); }); expect((await forgot(mailOf('owner'))).status).toBe(503);
    process.env.DEMO_STORE = '1'; expect((await forgot(mailOf('owner'))).status).toBe(403);
  } finally { for (const k of ['NCLEAN_SMS_CODE', 'NCLEAN_SMS_TOKEN', 'NCLEAN_SMS_URL', 'DEMO_STORE']) delete process.env[k]; }
});
