/**
 * The business's own subscription: trial, Monthly / Yearly plans, renewal through our Razorpay account (faked here),
 * and what locks when it ends. Runs on the database in .env (or DB_NAME); the account's row is put back afterwards.
 *
 *   npx jest tests/integration/store-subscription.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, StoreAccount, StorePlan, StorePlanPayment } = require('../../src/models');
const { IntegrationSetting } = require('../../src/models/billing.model');
const { AdminAuditLog } = require('../../src/models/pickup.model');
const integrations = require('../../src/services/integration.service');
const account = require('../../src/services/store-account.service');

jest.setTimeout(60000);
const DAY = 24 * 60 * 60 * 1000;
const MINE = '/api/v1/admin/store-subscription';
const SUPER = '/api/v1/superadmin/store-account';
const SECRET = 'jest-platform-secret';
const HOOK = 'jest-platform-hook';
const users = [];
const tokens = {};
let saved;
let location;
const orders = new Map(); // the fake Razorpay
const realFetch = global.fetch;

const call = (method, path, role, body) => request(app)[method](path).set('Authorization', `Bearer ${tokens[role]}`).send(body);
const sign = (text, secret) => crypto.createHmac('sha256', secret).update(text).digest('hex');
const setAccount = async (values) => { await StoreAccount.update(values, { where: { id: 1 } }); account.forget(); };
const pay = (id) => { Object.assign(orders.get(id), { status: 'paid', amount_paid: orders.get(id).amount }); return `pay_${id}`; };
const proof = (orderId, paymentId, secret = SECRET) => ({ razorpayOrderId: orderId, razorpayPaymentId: paymentId, razorpaySignature: sign(`${orderId}|${paymentId}`, secret) });

beforeAll(async () => {
  global.fetch = jest.fn(async (url, { method, headers, body } = {}) => {
    const answer = (status, data) => ({ ok: status < 400, status, statusText: '', json: async () => data });
    if (headers.Authorization !== `Basic ${Buffer.from(`rzp_test_platform:${SECRET}`).toString('base64')}`) return answer(401, { error: { description: 'wrong account' } });
    const path = String(url).replace('https://api.razorpay.com/v1', '');
    if (method === 'POST' && path === '/orders') {
      const o = { id: `order_${crypto.randomBytes(7).toString('hex')}`, status: 'created', amount_paid: 0, ...JSON.parse(body) };
      orders.set(o.id, o);
      return answer(200, o);
    }
    const [, , id, rest] = path.split('/');
    if (!orders.has(id)) return answer(404, {});
    return answer(200, rest ? { items: orders.get(id).status === 'paid' ? [{ id: `pay_${id}`, status: 'captured' }] : [] } : orders.get(id));
  });
  saved = {
    account: await StoreAccount.findByPk(1, { raw: true }), plans: await StorePlan.findAll({ raw: true }),
    keys: await IntegrationSetting.findOne({ where: { provider: account.PLATFORM } }),
  };
  await StorePlan.destroy({ where: {} });
  await integrations.saveIntegration(account.PLATFORM, { enabled: true, environments: { test: { config: { keyId: 'rzp_test_platform' }, secrets: { keySecret: SECRET, webhookSecret: HOOK } } } }, null);
  const code = `T${crypto.randomBytes(3).toString('hex')}`.toUpperCase();
  location = await Location.create({ name: 'Subscription test', code, invoicePrefix: code });
  for (const role of ['admin', 'manager', 'counter_staff', 'customer', 'superadmin']) {
    const branch = ['manager', 'counter_staff'].includes(role);
    const user = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, isVerified: true, role, name: `Sub ${role}`, locationId: branch ? location.id : null });
    users.push(user.id);
    tokens[role] = generateToken({ id: user.id, role });
  }
  await setAccount({ country: 'IN', arabicEnabled: false, billing: 'off', onTrial: false, period: null, paidUntil: null });
});

afterAll(async () => {
  global.fetch = realFetch;
  await StorePlanPayment.destroy({ where: { [require('sequelize').Op.or]: [{ gatewayOrderId: [...orders.keys()] }, { actorId: users }] } });
  await StorePlan.destroy({ where: {} });
  if (saved.plans.length) await StorePlan.bulkCreate(saved.plans);
  const { country, arabicEnabled, billing, onTrial, period, paidUntil } = saved.account;
  await setAccount({ country, arabicEnabled, billing, onTrial, period, paidUntil });
  if (saved.keys) await IntegrationSetting.update({ enabled: saved.keys.enabled, config: saved.keys.config, secretsEnc: saved.keys.secretsEnc, status: saved.keys.status }, { where: { provider: account.PLATFORM } });
  else await IntegrationSetting.destroy({ where: { provider: account.PLATFORM } });
  await AdminAuditLog.destroy({ where: { actorId: users } });
  await User.destroy({ where: { id: users } });
  await location.destroy();
  await sequelize.close();
});

describe('dates', () => {
  const at = (s) => new Date(s);
  test('a trial ends at the end of its last day in the business\'s country', () => {
    expect(account.endOfDay(at('2026-12-24T10:00:00Z'), 7, 330).toISOString()).toBe('2026-12-31T18:29:59.000Z');
    expect(account.endOfDay(at('2026-12-24T19:00:00Z'), 7, 330).toISOString()).toBe('2027-01-01T18:29:59.000Z'); // already the 25th in India
  });
  test('a month keeps to the calendar', () => {
    const next = (s, m) => account.addMonths(at(s), m, 330).toISOString();
    expect(next('2027-01-31T18:29:59Z', 1)).toBe('2027-02-28T18:29:59.000Z');
    expect(next('2026-12-31T18:29:59Z', 1)).toBe('2027-01-31T18:29:59.000Z');
    expect(next('2028-02-29T18:29:59Z', 12)).toBe('2029-02-28T18:29:59.000Z');
  });
  test('days left count local days, and the last day still works', () => {
    const a = { country: 'IN', billing: 'on', onTrial: true, paidUntil: at('2026-12-31T18:29:59Z') };
    expect(account.statusOf(a, Date.parse('2026-12-24T10:00:00Z'))).toMatchObject({ status: 'trial', daysLeft: 7, endsOn: '2026-12-31', warn: true, locked: false });
    expect(account.statusOf(a, Date.parse('2026-12-31T18:29:00Z'))).toMatchObject({ daysLeft: 0, locked: false });
    expect(account.statusOf(a, Date.parse('2026-12-31T18:30:00Z'))).toMatchObject({ status: 'ended', locked: true });
    expect(account.statusOf({ ...a, onTrial: false }, Date.parse('2026-12-10T10:00:00Z')).warn).toBe(false);
  });
});

describe('Super Admin', () => {
  test('nobody else may touch the account', async () => {
    for (const role of ['admin', 'manager', 'counter_staff', 'customer']) {
      expect((await call('get', SUPER, role)).status).toBe(403);
      expect((await call('post', `${SUPER}/end-date`, role, { date: '2030-01-01' })).status).toBe(403);
      expect((await call('put', `${SUPER}/plans/monthly`, role, { price: 1 })).status).toBe(403);
    }
  });
  test('the webhook address can be changed, only by the Super Admin and only to one that reaches this server', async () => {
    const PATH = '/api/v1/superadmin/integrations/platform_razorpay/webhook-address';
    const HERE = '/api/v1/payments/platform/webhook';
    const NEW = `https://pay.example.com${HERE}`;
    const save = (url, role = 'superadmin') => call('put', PATH, role, { url });
    const shown = async () => (await call('get', '/api/v1/superadmin/integrations', 'superadmin')).body.data.platform_razorpay;
    const before = process.env.PUBLIC_BASE_URL;
    process.env.PUBLIC_BASE_URL = 'https://store.example.com'; // supertest has a new port for each call
    const usual = `https://store.example.com${HERE}`;
    const razorpay = global.fetch;
    let answer = async () => ({ status: 404, json: async () => ({}) });
    global.fetch = jest.fn((url, options) => answer(url, options));
    try {
      for (const role of ['admin', 'manager', 'counter_staff', 'customer']) expect((await save(NEW, role)).status).toBe(403);
      for (const bad of ['pay.example.com', 'http://pay.example.com/x', 'ftp://a.b', `${NEW}?a=1`, 'https://a:b@pay.example.com/']) expect((await save(bad)).status).toBe(422);
      expect(global.fetch).not.toHaveBeenCalled();
      expect((await save(NEW)).status).toBe(422); // nothing there
      answer = async () => ({ status: 200, json: async () => ({ success: true, check: 'another server' }) });
      expect((await save(NEW)).status).toBe(422);
      answer = async () => { throw new Error('no such domain'); };
      expect((await save(NEW)).status).toBe(422);
      expect((await shown()).webhookUrl).toBe(usual);

      answer = async (url, { headers, body }) => { const res = await request(app).post(new URL(url).pathname).set(headers).send(body); return { status: res.status, json: async () => res.body }; };
      expect((await save(`https://pay.example.com/api/v1/wrong`)).status).toBe(422);
      expect((await save(` ${NEW} `)).body.data).toEqual({ webhookUrl: NEW, webhookUrlUsual: usual });
      // Saving the keys keeps it, and a changed address leaves the keys as they were
      await call('put', '/api/v1/superadmin/integrations/platform_razorpay', 'superadmin', { environments: { live: { config: { keyId: 'rzp_live_x' } } } });
      expect(await shown()).toMatchObject({ webhookUrl: NEW, enabled: true, environments: { test: { secrets: { webhookSecret: { set: true } } } } });
      expect((await save('')).body.data.webhookUrl).toBe(usual);
    } finally {
      global.fetch = razorpay;
      if (before === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = before;
    }
    // The check opens nothing: a report without a signature is still refused
    expect((await request(app).post(HERE).send({ event: 'order.paid' })).status).toBe(400);
  });
  test('there are only two plans, with checked prices', async () => {
    expect((await call('put', `${SUPER}/plans/weekly`, 'superadmin', { price: 10 })).status).toBe(404);
    for (const price of [0, -1, 'x', '', 2000000]) expect((await call('put', `${SUPER}/plans/monthly`, 'superadmin', { price })).status).toBe(422);
    for (const country of ['XX', '', 'constructor', ['IN']]) expect((await call('put', `${SUPER}/plans/monthly`, 'superadmin', { price: 999, country })).status).toBe(422);
    for (const taxPercent of [-1, 101, 'x', '']) expect((await call('put', `${SUPER}/plans/monthly`, 'superadmin', { price: 999, taxPercent })).status).toBe(422);
    await call('put', `${SUPER}/plans/monthly`, 'superadmin', { price: 999, taxPercent: 0 });
    const res = await call('put', `${SUPER}/plans/yearly`, 'superadmin', { price: 9999.5 }); // India's GST unless told otherwise
    expect(res.body.data.plans.map((p) => [p.country, p.period, p.price, p.taxPercent, p.total, p.currency])).toEqual([['IN', 'monthly', 999, 0, 999, 'INR'], ['IN', 'yearly', 9999.5, 18, 11799.41, 'INR']]);
  });
  test('each country has its own plans, and the owner sees and pays only their own country\'s', async () => {
    await call('put', `${SUPER}/plans/monthly`, 'superadmin', { country: 'AE', price: 119, currency: 'INR' });
    const all = await call('put', `${SUPER}/plans/yearly`, 'superadmin', { country: 'AE', price: 1199 });
    expect(all.body.data.plans.map((p) => `${p.country} ${p.period} ${p.total} ${p.currency}`)).toEqual(['IN monthly 999 INR', 'IN yearly 11799.41 INR', 'AE monthly 119 AED', 'AE yearly 1199 AED']);
    const mine = async () => (await call('get', MINE, 'admin')).body.data.plans.map((p) => [p.period, p.total, p.symbol]);
    expect(await mine()).toEqual([['monthly', 999, '₹'], ['yearly', 11799.41, '₹']]);
    await setAccount({ country: 'AE' });
    expect(await mine()).toEqual([['monthly', 119, 'AED '], ['yearly', 1199, 'AED ']]);
    expect((await call('post', `${MINE}/order`, 'admin', { period: 'yearly', country: 'IN' })).body.data).toMatchObject({ amount: 119900, currency: 'AED' });
    await setAccount({ country: 'SA' }); // no plans made for it yet
    expect(await mine()).toEqual([]);
    expect((await call('post', `${MINE}/order`, 'admin', { period: 'monthly' })).status).toBe(404);
    await setAccount({ country: 'IN' });
  });
  test('our keys are never sent to the owner', async () => {
    const res = await call('get', MINE, 'admin');
    expect(JSON.stringify(res.body)).not.toMatch(/jest-platform/);
    expect(JSON.stringify((await call('get', '/api/v1/admin/payment-gateway', 'admin')).body)).not.toMatch(/platform/);
  });
  test('the country sets the currency and offers Arabic', async () => {
    const res = await call('put', `${SUPER}/country`, 'superadmin', { country: 'AE' });
    expect(res.body.data.country).toMatchObject({ code: 'AE', currency: 'AED', arabic: true });
    expect((await call('put', `${SUPER}/country`, 'superadmin', { arabicEnabled: false })).body.data.country.arabic).toBe(false);
    expect((await call('put', `${SUPER}/country`, 'superadmin', { country: 'XX' })).status).toBe(422);
    expect((await call('put', `${SUPER}/country`, 'superadmin', { country: 'IN' })).body.data.country).toMatchObject({ currency: 'INR', arabic: false });
  });
});

describe('trial, renewal and lock', () => {
  test('a store without a subscription is never locked', async () => {
    expect((await call('get', MINE, 'admin')).body.data).toMatchObject({ status: 'off', locked: false, warn: false });
    expect((await call('get', '/api/v1/admin/locations', 'admin')).status).toBe(200);
  });

  test('a trial starts with 7 days and shows the alert', async () => {
    expect((await call('post', `${SUPER}/trial`, 'superadmin', {})).body.data).toMatchObject({ status: 'trial', daysLeft: 7, warn: true });
    const staff = (await call('get', MINE, 'counter_staff')).body.data;
    expect(staff).toMatchObject({ status: 'trial', daysLeft: 7 });
    expect(staff.plans).toBeUndefined();
    expect(staff.payments).toBeUndefined();
  });

  test('when it ends, everything but renewing is locked', async () => {
    await setAccount({ paidUntil: new Date(Date.now() - 1000) });
    for (const role of ['admin', 'manager', 'counter_staff']) {
      const res = await call('get', '/api/v1/admin/locations', role);
      expect(res.status).toBe(402);
      expect(res.body.code).toBe('SUBSCRIPTION_ENDED');
      expect((await call('get', '/api/v1/bookings', role)).status).toBe(402);
      expect((await call('get', '/api/v1/admin/me', role)).status).toBe(200);
      expect((await call('get', MINE, role)).body.data.locked).toBe(true);
    }
    // No way round the check by dressing up the address
    for (const p of ['/api/v1/admin/locations?x=/api/v1/admin/me', '/api/v1/admin/me/../locations', '/api/v1/admin/mexico']) expect((await call('get', p, 'admin')).status).not.toBe(200);
    // Customers keep their orders but can't place or pay for new ones; the Super Admin is never locked
    expect((await call('get', '/api/v1/bookings', 'customer')).status).toBe(200);
    for (const p of ['/bookings/confirm', '/pickups', '/wallet/create-order', '/subscriptions/subscribe']) {
      const res = await call('post', `/api/v1${p}`, 'customer', {});
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/not taking new orders/);
    }
    expect((await call('get', SUPER, 'superadmin')).status).toBe(200);
  });

  test('only the owner can renew', async () => {
    for (const role of ['manager', 'counter_staff']) {
      for (const p of ['order', 'verify', 'check']) expect((await call('post', `${MINE}/${p}`, role, { period: 'monthly' })).status).toBe(403);
    }
    expect((await call('post', `${MINE}/order`, 'admin', { period: 'weekly' })).status).toBe(422);
  });

  test('a payment unlocks the store, once', async () => {
    const order = (await call('post', `${MINE}/order`, 'admin', { period: 'monthly', amount: 1, price: 1 })).body.data;
    expect(order).toMatchObject({ amount: 99900, currency: 'INR', key: 'rzp_test_platform' });
    // Not paid, or signed with another secret: nothing changes
    expect((await call('post', `${MINE}/verify`, 'admin', proof(order.orderId, 'pay_x'))).status).toBe(400);
    const paymentId = pay(order.orderId);
    expect((await call('post', `${MINE}/verify`, 'admin', proof(order.orderId, paymentId, 'other'))).status).toBe(400);
    expect((await call('get', MINE, 'manager')).body.data.locked).toBe(true);
    // Twice at the same moment
    const [a, b] = await Promise.all([1, 2].map(() => call('post', `${MINE}/verify`, 'admin', proof(order.orderId, paymentId))));
    expect([a.status, b.status]).toEqual([200, 200]);
    const row = await StoreAccount.findByPk(1);
    expect(row.paidUntil.getTime()).toBe(account.addMonths(new Date(), 1, 330).getTime());
    expect((await call('get', '/api/v1/admin/locations', 'counter_staff')).status).toBe(200);
    expect(a.body.data).toMatchObject({ status: 'active', period: 'monthly', locked: false });
    expect(a.body.data.payments.filter((p) => p.reference === paymentId)).toHaveLength(1);
  });

  test('renewing early adds to the time left; the webhook works alone and is not counted twice', async () => {
    const before = (await StoreAccount.findByPk(1)).paidUntil;
    const order = (await call('post', `${MINE}/order`, 'admin', { period: 'yearly' })).body.data;
    expect(order.amount).toBe(1179941); // with 18% GST
    const paymentId = pay(order.orderId);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: order.orderId, status: 'captured' } } } });
    const hook = (secret) => request(app).post('/api/v1/payments/platform/webhook').set('Content-Type', 'application/json').set('X-Razorpay-Signature', sign(body, secret)).send(body);
    expect((await hook('wrong')).status).toBe(400);
    expect((await hook(HOOK)).body.status).toBe('processed');
    await hook(HOOK);
    const after = await call('post', `${MINE}/verify`, 'admin', proof(order.orderId, paymentId));
    expect(after.body.data.payments.find((p) => p.reference === paymentId)).toMatchObject({ amount: 11799.41, tax: 1799.91 });
    expect((await StoreAccount.findByPk(1)).paidUntil.getTime()).toBe(account.addMonths(before, 12, 330).getTime());
  });

  test('a payment whose answer was lost is found later', async () => {
    const order = (await call('post', `${MINE}/order`, 'admin', { period: 'monthly' })).body.data;
    expect((await call('post', `${MINE}/check`, 'admin')).body.message).toMatch(/No new payment/);
    await setAccount({ paidUntil: new Date(Date.now() - DAY) });
    pay(order.orderId);
    expect((await call('get', MINE, 'admin')).body.data).toMatchObject({ locked: false, status: 'active' }); // opening the page is enough
  });

  test('a changed price never gives a cheaper payment more', async () => {
    const order = (await call('post', `${MINE}/order`, 'admin', { period: 'monthly' })).body.data;
    orders.get(order.orderId).amount = 100;
    const id = pay(order.orderId);
    expect((await call('post', `${MINE}/verify`, 'admin', proof(order.orderId, id))).status).toBe(400);
  });

  test('a plan switched off can\'t be bought; without our keys the owner is told', async () => {
    await call('put', `${SUPER}/plans/yearly`, 'superadmin', { isActive: false });
    expect((await call('post', `${MINE}/order`, 'admin', { period: 'yearly' })).status).toBe(404);
    expect((await call('get', MINE, 'admin')).body.data.plans.map((p) => p.period)).toEqual(['monthly']);
    await integrations.saveIntegration(account.PLATFORM, { enabled: false }, null);
    expect((await call('post', `${MINE}/order`, 'admin', { period: 'monthly' })).status).toBe(503);
    expect((await call('get', MINE, 'admin')).body.data.canPayOnline).toBe(false);
  });

  test('the Super Admin can set the end date, record cash and switch it off', async () => {
    expect((await call('post', `${SUPER}/trial`, 'superadmin', {})).status).toBe(409); // a paid plan runs
    for (const date of ['', 'tomorrow', '2026-02-31', '1999-01-01']) expect((await call('post', `${SUPER}/end-date`, 'superadmin', { date })).status).toBe(422);
    expect((await call('post', `${SUPER}/end-date`, 'superadmin', { date: '2024-01-31' })).body.data).toMatchObject({ locked: true, endsOn: '2024-01-31' });
    const paid = await call('post', `${SUPER}/payments`, 'superadmin', { period: 'monthly', amount: 500, note: 'Cash' });
    expect(paid.body.data).toMatchObject({ locked: false, status: 'active' });
    expect(paid.body.data.payments[0]).toMatchObject({ amount: 500, source: 'manual', note: 'Cash' });
    expect((await call('post', `${SUPER}/payments`, 'superadmin', { period: 'yearly', amount: '' })).body.data.payments[0]).toMatchObject({ amount: 11799.41, tax: 1799.91 });
    expect((await call('post', `${SUPER}/off`, 'superadmin')).body.data).toMatchObject({ status: 'off', locked: false });
    expect(await AdminAuditLog.count({ where: { actorId: users, action: 'store_account.end_date' } })).toBe(1);
  });
});
