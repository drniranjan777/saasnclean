/**
 * What the Super Admin gives a store: months, how many stores it may have open, and what it uses (SMS, WhatsApp, our emails).
 * Runs on the database in .env (or DB_NAME); the account's row is put back and what it makes is deleted afterwards.
 *
 *   npx jest tests/integration/store-limits.test.js --runInBand
 */
Object.assign(process.env, { WEBSITE_ENABLED: '1', TRIALS_URL: 'http://trials.test', TRIALS_TOKEN: 'k'.repeat(40) });
const request = require('supertest');
const crypto = require('crypto');
const { Op } = require('sequelize');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, StoreAccount, StorePlanPayment, IntegrationSetting, AuthAuditLog } = require('../../src/models');
const account = require('../../src/services/store-account.service');
const usage = require('../../src/services/usage.service');

jest.setTimeout(60000);
const SUPER = '/api/v1/superadmin/store-account';
const STORES = '/api/v1/superadmin/website/stores';
const PLACES = '/api/v1/admin/locations';
const RUN = crypto.randomBytes(2).toString('hex').toUpperCase();
const users = []; const tokens = {}; const logs = [];
const realFetch = global.fetch;
let saved; let open; let n = 0; // `open`: stores there before
const call = (method, path, role, body) => request(app)[method](path).set('Authorization', `Bearer ${tokens[role]}`).send(body);
const setAccount = async (values) => { await StoreAccount.update(values, { where: { id: 1 } }); account.forget(); };
const place = (more) => { n += 1; return { name: `Limit ${RUN} ${n}`, code: `L${RUN}${n}`, ...more }; };
const add = (more, role = 'admin') => call('post', PLACES, role, place(more));
const log = async (row, at = new Date()) => { const r = await AuthAuditLog.create({ outcome: 'sent', ...row }); logs.push(r.id); await sequelize.query('UPDATE auth_audit_logs SET created_at = :at WHERE id = :id', { replacements: { at, id: r.id } }); };

beforeAll(async () => {
  saved = await StoreAccount.findByPk(1, { raw: true });
  open = await Location.count({ where: { isActive: true } });
  for (const role of ['admin', 'counter_staff', 'workshop_staff', 'superadmin']) {
    const branch = role.endsWith('_staff');
    const u = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, isVerified: true, role, name: `Limit ${role}`, locationId: branch ? (await Location.findOne()).id : null });
    users.push(u.id); tokens[role] = generateToken({ id: u.id, role });
  }
});
beforeEach(() => setAccount({ country: 'IN', billing: 'on', onTrial: false, period: 'monthly', paidUntil: new Date('2099-01-31T18:29:59Z'), maxLocations: null }));
afterAll(async () => {
  global.fetch = realFetch;
  await StorePlanPayment.destroy({ where: { actorId: users } });
  await Location.destroy({ where: { code: { [Op.like]: `L${RUN}%` } } });
  await AuthAuditLog.destroy({ where: { [Op.or]: [{ id: logs }, { userId: users }] } });
  await IntegrationSetting.destroy({ where: { provider: 'usage_prices' } });
  await User.destroy({ where: { id: users } });
  const { id, created_at: c, updated_at: u, ...before } = saved; await setAccount(before);
  await sequelize.close();
});

describe('months', () => {
  const give = (body, role = 'superadmin') => call('post', `${SUPER}/months`, role, { amount: 100, ...body });

  test('are added after the time still there, with what was paid', async () => {
    const res = await give({ months: 3, amount: '4500.50', note: ' Bank transfer 77 ', shownEnd: '2099-01-31' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'active', endsOn: '2099-04-30', period: '3 months', months: [1, 2, 3, 6, 12] });
    expect(res.body.data.payments[0]).toMatchObject({ label: '3 months', amount: 4500.5, tax: 0, source: 'manual', from: '2099-01-31', to: '2099-04-30', note: 'Bank transfer 77' });
    expect((await give({ months: 1 })).body.data).toMatchObject({ endsOn: '2099-05-30', period: 'monthly' });
    expect((await give({ months: 12, amount: 0 })).body.data).toMatchObject({ endsOn: '2100-05-30', period: 'yearly' });
    // The owner reads the same
    expect((await call('get', '/api/v1/admin/store-subscription', 'admin')).body.data.payments[2].label).toBe('3 months');
  });

  test('a trial becomes paid and keeps its days; an ended store opens again, from today', async () => {
    await setAccount({ onTrial: true, period: null });
    expect((await give({ months: 2 })).body.data).toMatchObject({ status: 'active', endsOn: '2099-03-31', period: '2 months' });
    await setAccount({ paidUntil: new Date('2026-01-01T18:29:59Z') });
    expect((await call('get', PLACES, 'admin')).status).toBe(402);
    const { data } = (await give({ months: 1 })).body; const today = new Date(Date.now() + 330 * 60000);
    expect(data.locked).toBe(false); expect(data.daysLeft).toBeGreaterThan(26); expect(new Date(data.endsOn) > today).toBe(true);
    expect((await call('get', PLACES, 'admin')).status).toBe(200);
  });

  test('a second click adds nothing', async () => {
    const both = await Promise.all([1, 2].map(() => give({ months: 6, shownEnd: '2099-01-31' })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await call('get', SUPER, 'superadmin')).body.data.endsOn).toBe('2099-07-31');
  });

  test('only our Super Admin, and only sensible values', async () => {
    for (const role of ['admin', 'counter_staff']) { expect((await give({ months: 1 }, role)).status).toBe(403); expect((await call('put', `${SUPER}/limit`, role, { allowed: 9 })).status).toBe(403); }
    for (const months of [0, 4, -1, 1.5, '3', null, undefined, [3]]) expect((await give({ months })).status).toBe(422);
    for (const amount of ['', null, -1, 'x', true, 1e9]) expect((await give({ months: 1, amount })).status).toBe(422);
    expect((await call('get', SUPER, 'superadmin')).body.data.endsOn).toBe('2099-01-31');
  });
});

describe('stores allowed', () => {
  const limit = (allowed) => call('put', `${SUPER}/limit`, 'superadmin', { allowed });

  test('no limit until one is set; then no more can be added or opened again', async () => {
    const first = await add(); expect(first.status).toBe(201);
    const res = await limit(open + 2); expect(res.status).toBe(200); expect(res.body.data.stores).toEqual({ allowed: open + 2, used: open + 1 });
    const second = await add(); expect(second.status).toBe(201);
    const third = await add(); expect(third.status).toBe(409); expect(third.body.message).toMatch(/Contact NClean to add more/);
    expect((await call('get', '/api/v1/admin/store-subscription', 'admin')).body.data.stores).toEqual({ allowed: open + 2, used: open + 2 });
    expect((await call('get', '/api/v1/admin/store-subscription', 'counter_staff')).body.data.stores).toBeUndefined();

    // Closing one makes room, for a new one or for itself
    const put = (row, body) => call('put', `${PLACES}/${row.body.data.id}`, 'admin', body);
    expect((await put(second, { isActive: false })).status).toBe(200);
    const next = await add(); expect(next.status).toBe(201);
    expect((await put(second, { isActive: true })).status).toBe(409);
    expect((await put(second, { name: `Limit ${RUN} renamed` })).status).toBe(200);
    // An open one can be saved as before, also with "open" in the form
    expect((await put(first, { isActive: true, name: `Limit ${RUN} first` })).status).toBe(200);
    // A closed one may be prepared, and is opened when there is room
    expect((await add({ isActive: false })).status).toBe(201);
    await limit(null); expect((await put(second, { isActive: true })).status).toBe(200);
  });

  test('two at the same moment cannot both take the last place', async () => {
    await limit((await Location.count({ where: { isActive: true } })) + 1);
    const both = await Promise.all([add(), add(), add()]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  });

  test('a lower number closes nothing; wrong numbers are refused', async () => {
    const before = await Location.count({ where: { isActive: true } });
    expect((await limit(1)).body.data.stores).toEqual({ allowed: 1, used: before });
    expect((await call('get', PLACES, 'admin')).status).toBe(200); expect((await add()).status).toBe(409);
    for (const bad of [0, -1, 1.5, '2', 501, undefined, true]) expect((await limit(bad)).status).toBe(422);
  });
});

test('usage: SMS by calendar month, without test codes; WhatsApp when the counter opens it', async () => {
  const { month, last, today } = usage.starts(330);
  expect(usage.starts(330, Date.parse('2026-12-31T18:30:00Z'))).toEqual({ today: new Date('2026-12-31T18:30:00Z'), month: new Date('2026-12-31T18:30:00Z'), last: new Date('2026-11-30T18:30:00Z') });
  const before = (await call('get', SUPER, 'superadmin')).body.data.usage;
  await log({ action: 'otp_send', provider: 'bulksms' }); await log({ action: 'otp_send', provider: 'twilio' }, new Date(month.getTime() - 1000)); await log({ action: 'otp_send', provider: 'bulksms' }, new Date(last.getTime() - 1000));
  await log({ action: 'otp_send', provider: 'static' }); await log({ action: 'otp_send', provider: 'console' }); await log({ action: 'otp_send', provider: 'bulksms', outcome: 'failed' }); await log({ action: 'otp_verify', provider: 'bulksms', outcome: 'verified' });
  expect((await call('post', '/api/v1/admin/whatsapp-opened', 'counter_staff')).status).toBe(200);
  expect((await call('post', '/api/v1/admin/whatsapp-opened', 'workshop_staff')).status).toBe(403);
  const { usage: now } = (await call('get', SUPER, 'superadmin')).body.data;
  expect(now.sms).toEqual({ today: before.sms.today + 1, month: before.sms.month + 1, lastMonth: before.sms.lastMonth + 1 });
  expect(now.whatsapp.month).toBe(before.whatsapp.month + 1); expect(today >= month).toBe(true);
});

test('a database not migrated yet: the store works, without a limit', async () => {
  await sequelize.query('ALTER TABLE store_account RENAME COLUMN max_locations TO max_locations_x');
  try { account.forget(); expect(await account.readAccount()).toMatchObject({ billing: 'on', maxLocations: null }); expect((await call('get', PLACES, 'admin')).status).toBe(200); } finally { await sequelize.query('ALTER TABLE store_account RENAME COLUMN max_locations_x TO max_locations'); account.forget(); }
});

describe('all stores, on our own server', () => {
  let asked; let reply;
  beforeEach(() => {
    asked = []; reply = () => [200, { data: {} }];
    global.fetch = jest.fn(async (url, o) => { const body = JSON.parse(o.body); asked.push(body); const [status, answer] = reply(body); return { ok: status < 400, status, json: async () => answer }; });
  });
  afterEach(() => { global.fetch = realFetch; });

  test('each one\'s time, stores and SMS, and our own emails', async () => {
    const code = `S${RUN}`; await log({ action: 'store_sms', provider: 'bulksms', ip: `store:${code}` }); await log({ action: 'store_sms', provider: 'bulksms', ip: `store:${code}`, outcome: 'failed' });
    await log({ action: 'website_email', provider: 'email' });
    reply = () => [200, { data: { [code]: { country: 'AE', billing: 'on', onTrial: true, period: null, paidUntil: '2099-01-31T19:59:59.000Z', maxLocations: 2, used: 1, whatsapp: 5 }, OLD: null } }];
    const { data } = (await call('get', `${STORES}/usage`, 'superadmin')).body;
    expect(asked).toEqual([{ do: 'accounts' }]);
    expect(data.accounts).toEqual({ OLD: null, [code]: expect.objectContaining({ status: 'trial', endsOn: '2099-01-31', stores: { allowed: 2, used: 1 }, whatsapp: 5, symbol: expect.stringContaining('AED') }) });
    expect(data.sms[code]).toEqual({ today: 1, month: 1, lastMonth: 0 }); expect(data.emails.month).toBeGreaterThan(0); expect(data.prices).toEqual({ IN: null, abroad: null });
  });

  test('the payments of every store in one list, the newest first', async () => {
    const row = (more) => ({ id: crypto.randomUUID(), period: 'monthly', amount: '1770.00', tax: '270.00', currency: 'INR', source: 'razorpay', status: 'created', environment: 'live', note: null, gatewayPaymentId: null, periodFrom: null, periodTo: null, paidAt: null, created_at: '2098-01-01T10:00:00.000Z', ...more });
    reply = () => [200, { data: { stores: {
      SHOPA: { name: 'Shop A', country: 'IN', payments: [row({ note: 'Declined', gatewayPaymentId: 'pay_1' }), row({ created_at: '2098-01-04T10:00:00.000Z' })] },
      SHOPB: { name: 'Shop B', country: 'AE', payments: [row({ status: 'paid', currency: 'AED', paidAt: '2098-01-03T21:00:00.000Z', periodFrom: '2098-01-03T21:00:00.000Z', periodTo: '2098-02-04T19:59:59.000Z', environment: 'test' })] },
      SHOPC: { name: 'Shop C', country: 'IN', payments: null },
    } } }];
    expect((await call('get', `${STORES}/payments`, 'admin')).status).toBe(403);
    const { data } = (await call('get', `${STORES}/payments`, 'superadmin')).body;
    expect(asked).toEqual([{ do: 'payments' }]); expect(data.unread).toEqual(['SHOPC']);
    expect(data.payments.slice(0, 3)).toEqual([
      expect.objectContaining({ code: 'SHOPA', name: 'Shop A', state: 'open', amount: 1770, test: false }),
      expect.objectContaining({ code: 'SHOPB', state: 'paid', symbol: expect.stringContaining('AED'), test: true, from: '2098-01-04', to: '2098-02-04' }),
      expect.objectContaining({ code: 'SHOPA', state: 'failed', note: 'Declined', reference: 'pay_1' }),
    ]);
  });

  test('a price for one SMS', async () => {
    const save = (body, role = 'superadmin') => call('put', `${STORES}/prices`, role, body);
    expect((await save({ IN: 1 }, 'admin')).status).toBe(403);
    for (const IN of [-1, 'x', 101, true]) expect((await save({ IN })).status).toBe(422);
    expect((await save({ IN: '0.18', abroad: '' })).body.data).toEqual({ IN: 0.18, abroad: null });
    expect((await call('get', `${STORES}/usage`, 'superadmin')).body.data.prices).toEqual({ IN: 0.18, abroad: null });
  });

  test('a change goes to that store, and what it answers is told', async () => {
    const change = (body, role = 'superadmin', code = 'freshwash') => call('post', `${STORES}/${code}/account`, role, body);
    expect((await change({ do: 'months', months: 3, amount: 10, note: 'x', shownEnd: null })).status).toBe(200);
    expect(asked[0]).toEqual({ do: 'account', code: 'FRESHWASH', method: 'POST', path: '/store-account/months', values: { months: 3, amount: 10, note: 'x', shownEnd: null } });
    await change({ do: 'limit', allowed: 2 }); expect(asked[1]).toMatchObject({ method: 'PUT', path: '/store-account/limit', values: { allowed: 2 } });
    reply = () => [409, { message: 'The last day has changed meanwhile.' }]; const no = await change({ do: 'months', months: 1 }); expect(no.status).toBe(409); expect(no.body.message).toMatch(/last day has changed/);
    const before = asked.length; for (const what of ['off', 'constructor', undefined]) expect((await change({ do: what })).status).toBe(422);
    expect((await change({ do: 'limit', allowed: 2 }, 'superadmin', 'DEMO')).status).toBe(422); expect((await change({ do: 'limit', allowed: 2 }, 'admin')).status).toBe(403); expect(asked).toHaveLength(before);
  });
});
