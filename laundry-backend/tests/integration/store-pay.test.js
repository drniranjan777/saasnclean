/**
 * A store's owner pays for the plan into NClean's one Razorpay account: the keys are only on our own server, and its one
 * webhook tells the store. This process plays both: what the store asks "https://ours.test" comes back to this same app.
 * Razorpay is faked. Runs on the database in .env (or DB_NAME); the account's row is put back afterwards.
 *
 *   npx jest tests/integration/store-pay.test.js --runInBand
 */
Object.assign(process.env, { WEBSITE_ENABLED: '1', TRIALS_TOKEN: 'jest-trials-token', NCLEAN_SMS_URL: 'https://ours.test/api/v1', STORE_PANEL_URL: 'https://panel.test' });
delete process.env.TRIAL_STORE;
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, StoreAccount, StorePlan, StorePlanPayment } = require('../../src/models');
const { IntegrationSetting } = require('../../src/models/billing.model');
const { AdminAuditLog } = require('../../src/models/pickup.model');
const integrations = require('../../src/services/integration.service');
const account = require('../../src/services/store-account.service');
const storePay = require('../../src/services/store-pay.service');
const { tokenFor } = require('../../src/services/store-sms.service');

jest.setTimeout(60000);
const MINE = '/api/v1/admin/store-subscription'; const HOOK = '/api/v1/payments/platform/webhook'; const KEYS = '/api/v1/superadmin/integrations/platform_razorpay';
const SECRET = 'jest-our-secret'; const HOOK_SECRET = 'jest-our-hook';
const realFetch = global.fetch; const orders = new Map(); const users = []; const tokens = {};
let saved; let calls; let ourServer; let storeAnswers;

const call = (method, path, role, body) => request(app)[method](path).set('Authorization', `Bearer ${tokens[role]}`).send(body);
const sign = (text, secret) => crypto.createHmac('sha256', secret).update(text).digest('hex');
/** This process is the store FRESHWASH, or our own server */
const beStore = () => Object.assign(process.env, { NCLEAN_SMS_CODE: 'FRESHWASH', NCLEAN_SMS_TOKEN: tokenFor('FRESHWASH') });
const beOurs = () => { delete process.env.NCLEAN_SMS_CODE; delete process.env.NCLEAN_SMS_TOKEN; };
const pay = (id) => { Object.assign(orders.get(id), { status: 'paid', amount_paid: orders.get(id).amount }); return `pay_${id}`; };
const until = async () => { account.forget(); return new Date((await account.readAccount()).paidUntil).getTime(); };
const start = async (period = 'monthly') => call('post', `${MINE}/order`, 'admin', { period });
const report = (orderId, secret = HOOK_SECRET) => {
  const body = JSON.stringify({ event: 'order.paid', payload: { payment: { entity: { id: `pay_${orderId}`, order_id: orderId } } } });
  return request(app).post(HOOK).set('Content-Type', 'application/json').set('X-Razorpay-Signature', sign(body, secret)).send(body);
};

beforeAll(async () => {
  global.fetch = jest.fn(async (url, { method = 'GET', headers = {}, body } = {}) => {
    const at = new URL(url); const answer = (status, data) => ({ ok: status < 400, status, statusText: '', json: async () => data });
    calls.push(`${at.host}${at.pathname}`);
    if (!ourServer) throw new Error('no answer'); // nor Razorpay: this process has the keys too, and would ask it by itself
    if (at.host === 'ours.test') {
      const r = await request(app).post(at.pathname).set(headers).send(body); return answer(r.status, r.body);
    }
    if (at.host === 'panel.test') return answer(200, { data: { apiUrl: 'https://store.test/api/v1' } });
    if (at.host === 'store.test') { storeAnswers.push(JSON.parse(body)); return answer(200, {}); }
    if (headers.Authorization !== `Basic ${Buffer.from(`rzp_test_ours:${SECRET}`).toString('base64')}`) return answer(401, { error: { description: 'wrong account' } });
    const path = at.pathname.replace('/v1', '');
    if (method === 'POST') { const o = { id: `order_${crypto.randomBytes(7).toString('hex')}`, status: 'created', amount_paid: 0, ...JSON.parse(body) }; orders.set(o.id, o); return answer(200, o); }
    const [, , id, rest] = path.split('/'); if (!orders.has(id)) return answer(404, {});
    return answer(200, rest ? { items: [...(orders.get(id).tries || []), ...(orders.get(id).status === 'paid' ? [{ id: `pay_${id}`, status: 'captured' }] : [])] } : orders.get(id));
  });
  calls = [];
  saved = { account: await StoreAccount.findByPk(1, { raw: true }), plans: await StorePlan.findAll({ raw: true }), keys: await IntegrationSetting.findOne({ where: { provider: account.PLATFORM }, raw: true }) };
  for (const role of ['admin', 'manager', 'superadmin']) { const u = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, isVerified: true, role, name: `Pay ${role}` }); users.push(u.id); tokens[role] = generateToken({ id: u.id, role }); }
  await StorePlan.destroy({ where: {} }); await IntegrationSetting.destroy({ where: { provider: account.PLATFORM } });
  await StoreAccount.findOrCreate({ where: { id: 1 }, defaults: { id: 1 } });
  await StoreAccount.update({ country: 'IN', billing: 'on', onTrial: true, period: null, paidUntil: new Date(Date.now() + 86400000) }, { where: { id: 1 } }); account.forget();
  await account.savePlan('monthly', { price: 1500, taxPercent: 18 });
});
beforeEach(() => { calls = []; storeAnswers = []; ourServer = true; storePay.forget(); beStore(); });
afterAll(async () => {
  global.fetch = realFetch; beOurs();
  await StorePlanPayment.destroy({ where: { gatewayOrderId: [...orders.keys()] } }); await StorePlan.destroy({ where: {} }); if (saved.plans.length) await StorePlan.bulkCreate(saved.plans);
  if (saved.account) await StoreAccount.update(saved.account, { where: { id: 1 } }); else await StoreAccount.destroy({ where: { id: 1 } });
  await IntegrationSetting.destroy({ where: { provider: account.PLATFORM } }); if (saved.keys) await IntegrationSetting.create(saved.keys);
  await AdminAuditLog.destroy({ where: { actorId: users } }); await User.destroy({ where: { id: users } }); await sequelize.close();
});

test('without keys on our server nobody can pay, and a store has no place for them', async () => {
  expect((await call('get', MINE, 'admin')).body.data.canPayOnline).toBe(false);
  expect((await start()).status).toBe(503);
  expect((await call('get', '/api/v1/superadmin/store-account', 'superadmin')).body.data).toMatchObject({ centralPay: true, canPayOnline: false });
  expect((await call('get', '/api/v1/superadmin/integrations', 'superadmin')).body.data.platform_razorpay).toBeUndefined();
  for (const [method, path] of [['put', KEYS], ['post', `${KEYS}/test`], ['put', `${KEYS}/webhook-address`]]) expect((await call(method, path, 'superadmin', {})).status).toBe(422);
  beOurs();
  const keys = { enabled: true, environments: { test: { config: { keyId: 'rzp_test_ours' }, secrets: { keySecret: SECRET, webhookSecret: HOOK_SECRET } } } };
  expect((await call('put', KEYS, 'superadmin', keys)).status).toBe(200); // once, for all stores
  expect((await call('get', '/api/v1/superadmin/store-account', 'superadmin')).body.data).toMatchObject({ centralPay: false, forAllStores: true, canPayOnline: true });
});

test('the owner pays through our server, and the time is added once', async () => {
  expect((await call('get', MINE, 'admin')).body.data.canPayOnline).toBe(true);
  expect((await call('post', `${MINE}/order`, 'manager', { period: 'monthly' })).status).toBe(403);
  const { body: { data }, status } = await start(); expect(status).toBe(201);
  expect(data).toEqual({ orderId: expect.any(String), amount: 177000, currency: 'INR', key: 'rzp_test_ours', period: 'monthly', label: 'Monthly' }); // the public key id only
  expect(calls).toContain('ours.test/api/v1/store-pay/order');
  expect(orders.get(data.orderId).notes).toMatchObject({ purpose: 'store_plan', store: 'FRESHWASH' });
  const id = `pay_${data.orderId}`; const proof = (secret) => ({ razorpayOrderId: data.orderId, razorpayPaymentId: id, razorpaySignature: sign(`${data.orderId}|${id}`, secret) });
  const before = await until();
  expect((await call('post', `${MINE}/verify`, 'admin', proof(SECRET))).status).toBe(400); // not paid yet
  pay(data.orderId);
  expect((await call('post', `${MINE}/verify`, 'admin', proof('wrong'))).status).toBe(400); expect(await until()).toBe(before);
  const done = await call('post', `${MINE}/verify`, 'admin', proof(SECRET)); expect(done.status).toBe(200); expect(done.body.data).toMatchObject({ status: 'active', period: 'monthly' });
  const after = await until(); expect(after - before).toBeGreaterThan(27 * 86400000);
  expect((await request(app).post(HOOK).send({ payload: { payment: { entity: { order_id: data.orderId } } } })).body.status).toBe('processed');
  expect(await until()).toBe(after); // reported again: nothing more
  expect(await StorePlanPayment.findOne({ where: { gatewayOrderId: data.orderId }, raw: true })).toMatchObject({ status: 'paid', environment: 'test', gatewayPaymentId: id });
});

test('a report to a store is only a hint: Razorpay\'s record decides', async () => {
  const { orderId } = (await start()).body.data; const before = await until();
  const hint = (body) => request(app).post(HOOK).send(body); const paid = { event: 'order.paid', payload: { payment: { entity: { id: 'x', order_id: orderId } } } };
  expect((await hint(paid)).status).toBe(200); expect(await until()).toBe(before); // says paid, is not
  for (const odd of [{}, { payload: { payment: { entity: { order_id: { a: 1 } } } } }, { payload: { payment: { entity: { order_id: 'order_other' } } } }]) expect((await hint(odd)).body.status).toBe('ignored');
  pay(orderId); ourServer = false; expect((await hint(paid)).status).toBe(500); expect(await until()).toBe(before);
  ourServer = true; const both = await Promise.all([hint(paid), hint(paid)]); expect(both.map((r) => r.status)).toEqual([200, 200]);
  const after = await until(); expect(after).toBeGreaterThan(before); expect(after - before).toBeLessThan(32 * 86400000);
});

test('a payment nobody reported is found by the store itself', async () => {
  const { orderId } = (await start()).body.data; const before = await until(); pay(orderId);
  expect((await call('post', `${MINE}/check`, 'admin')).body.message).toMatch(/^Payment found/); expect(await until()).toBeGreaterThan(before);
});

test('a failed payment shows to the Super Admin with its reason, adds no time, and can still be paid', async () => {
  const { orderId } = (await start()).body.data; const before = await until(); const where = { where: { gatewayOrderId: orderId } };
  const { id } = await StorePlanPayment.findOne(where);
  const inSuper = async () => (await call('get', '/api/v1/superadmin/store-account', 'superadmin')).body.data.payments.find((p) => p.id === id);
  expect(await inSuper()).toMatchObject({ state: 'open', reference: null, test: true, to: null });
  const failed = (n, at, more) => ({ id: `pay_f${n}_${orderId}`, status: 'failed', created_at: at, ...more });
  Object.assign(orders.get(orderId), { status: 'attempted', tries: [failed(2, 200, { error_description: 'Payment was declined by the bank' }), failed(1, 100, { error_reason: 'payment_cancelled' })] });
  await call('post', `${MINE}/check`, 'admin');
  expect(await inSuper()).toMatchObject({ state: 'failed', note: 'Payment was declined by the bank', reference: `pay_f2_${orderId}`, paidAt: null });
  expect(await until()).toBe(before);
  expect((await call('get', MINE, 'admin')).body.data.payments.some((p) => p.id === id)).toBe(false); // the owner sees what was paid
  // Razorpay reports a failure on our own server's store, if that event is ticked
  beOurs(); const body = JSON.stringify({ event: 'payment.failed', payload: { payment: { entity: { id: 'x', order_id: orderId } } } });
  orders.get(orderId).notes.store = 'FRESHWASH'; orders.get(orderId).tries.push(failed(3, 300, {}));
  expect((await request(app).post(HOOK).set('Content-Type', 'application/json').set('X-Razorpay-Signature', sign(body, HOOK_SECRET)).send(body)).body.status).toBe('processed');
  expect(await inSuper()).toMatchObject({ state: 'failed', note: 'Razorpay gave no reason' }); expect(await until()).toBe(before);
  beStore(); const pid = pay(orderId); await call('post', `${MINE}/check`, 'admin');
  expect(await inSuper()).toMatchObject({ state: 'paid', note: null, reference: pid }); expect(await until()).toBeGreaterThan(before);
});

test('our one webhook tells the store it belongs to, and leaves other orders alone', async () => {
  const theirs = { id: 'order_theirs1', status: 'paid', amount: 100, amount_paid: 100, currency: 'INR', notes: { purpose: 'store_plan', paymentId: 'p', store: 'SPARKLE' } };
  orders.set(theirs.id, theirs); orders.set('order_shop', { ...theirs, id: 'order_shop', notes: {} });
  beOurs();
  expect((await report(theirs.id, 'wrong')).status).toBe(400); expect(storeAnswers).toEqual([]);
  expect((await report(theirs.id)).body.status).toBe('passed on');
  for (let i = 0; i < 100 && !storeAnswers.length; i++) await new Promise((r) => setTimeout(r, 20));
  expect(calls).toEqual(expect.arrayContaining(['panel.test/clients/SPARKLE', 'store.test/api/v1/payments/platform/webhook']));
  expect(storeAnswers).toEqual([{ event: 'order.paid', payload: { payment: { entity: { id: `pay_${theirs.id}`, order_id: theirs.id } } } }]);
  calls = []; expect(await storePay.passOn('order_shop', 'x')).toBe(false); expect(calls).toEqual(['api.razorpay.com/v1/orders/order_shop']);
});

test('a store reaches only its own payments, with its own token', async () => {
  const ask = (what, body, token = tokenFor('FRESHWASH')) => request(app).post(`/api/v1/store-pay/${what}`).set('Authorization', `Bearer ${token}`).send({ code: 'FRESHWASH', ...body });
  for (const what of ['ready', 'order', 'verify', 'find']) expect((await ask(what, {}, tokenFor('SPARKLE'))).status).toBe(401);
  expect((await ask('find', { orderId: 'order_theirs1' })).status).toBe(404);
  expect((await ask('find', { orderId: 'order_1/../../payments' })).status).toBe(422);
  const good = { paymentId: crypto.randomUUID(), period: 'monthly', amount: 100, currency: 'INR' };
  for (const bad of [{ amount: 0 }, { amount: '100' }, { amount: 3e6 }, { currency: 'XXX' }, { period: 'weekly' }, { paymentId: 'x' }]) expect((await ask('order', { ...good, ...bad })).status).toBe(422);
  expect(JSON.stringify((await ask('ready')).body)).not.toContain(SECRET);
  process.env.WEBSITE_ENABLED = '0'; expect((await ask('ready')).status).toBe(404); process.env.WEBSITE_ENABLED = '1';
});

test('a free trial from the website does not pay this way, and our server being away is told in plain words', async () => {
  process.env.TRIAL_STORE = '1'; expect(storePay.central()).toBe(false); delete process.env.TRIAL_STORE; expect(storePay.central()).toBe(true);
  await storePay.status(); ourServer = false; const r = await start(); expect(r.status).toBe(503); expect(r.body.message).toMatch(/did not answer/);
});
