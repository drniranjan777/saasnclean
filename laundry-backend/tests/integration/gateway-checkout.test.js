/**
 * Customers' payments through Stripe, PayPal, PayTabs and Telr (all faked here): which country gets which, the
 * owner's keys, and that money is counted only when the gateway itself says so, once.
 *
 *   npx jest tests/integration/gateway-checkout.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const { Op } = require('sequelize');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Location, StoreAccount, GatewayCheckout, Booking } = require('../../src/models');
const { Wallet, WalletTransaction } = require('../../src/models/wallet.model');
const { IntegrationSetting, Invoice, Payment } = require('../../src/models/billing.model');
const BookingEvent = require('../../src/models/booking-event.model');
const { AdminAuditLog } = require('../../src/models/pickup.model');
const account = require('../../src/services/store-account.service');
const checkout = require('../../src/services/gateway-checkout.service');
const { applyRuntimeConfig } = require('../../src/services/integration.service');

jest.setTimeout(60000);
const OWNER = '/api/v1/admin/payment-gateway';
const realFetch = global.fetch;
const users = {};
const tokens = {};
const pages = new Map(); // the gateways' own records, by reference
let saved;
let savedRows;
let location;
let booking;
let captures = 0;

const KEYS = {
  stripe: { secrets: { secretKey: 'sk_test_jestkey' } },
  paypal: { config: { clientId: 'jest-client' }, secrets: { clientSecret: 'jest-paypal' } },
  paytabs: { config: { profileId: '1234' }, secrets: { serverKey: 'jest-paytabs' } },
  telr: { config: { storeId: '777' }, secrets: { authKey: 'jest-auth', apiKey: 'jest-api' } },
};
const call = (method, path, role, body) => request(app)[method](path).set('Authorization', `Bearer ${tokens[role]}`).send(body);
const basic = (u, p) => `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`;
const country = async (code) => { await StoreAccount.update({ country: code, billing: 'off' }, { where: { id: 1 } }); account.forget(); };
const connect = (provider, extra = {}) => call('put', `${OWNER}/${provider}`, 'admin', { enabled: true, environment: 'test', environments: { test: KEYS[provider] }, ...extra });
const newId = () => crypto.randomBytes(6).toString('hex');

/** The four gateways: each checks the keys, remembers the page it opened and answers in its own words */
const fakeGateways = async (url, { method = 'GET', headers = {}, body } = {}) => {
  const answer = (status, data) => ({ ok: status < 400, status, json: async () => data });
  const { host, pathname } = new URL(url);
  const auth = headers.Authorization || headers.authorization;
  if (host === 'api.stripe.com') {
    if (auth !== basic('sk_test_jestkey', '')) return answer(401, { error: { message: 'Invalid API Key' } });
    if (pathname === '/v1/balance') return answer(200, {});
    if (method === 'POST') {
      const f = new URLSearchParams(body);
      const p = { id: `cs_${newId()}`, amount: Number(f.get('line_items[0][price_data][unit_amount]')), currency: f.get('line_items[0][price_data][currency]'), own: f.get('client_reference_id'), state: 'open' };
      pages.set(p.id, p);
      return answer(200, { id: p.id, url: `https://checkout.stripe.com/${p.id}` });
    }
    const p = pages.get(pathname.split('/').pop());
    return answer(200, { id: p.id, client_reference_id: p.own, status: p.state === 'paid' ? 'complete' : p.state === 'failed' ? 'expired' : 'open', payment_status: p.state === 'paid' ? 'paid' : 'unpaid', payment_intent: `pi_${p.id}`, amount_total: p.amount, currency: p.currency });
  }
  if (host === 'api-m.sandbox.paypal.com') {
    if (pathname === '/v1/oauth2/token') return auth === basic('jest-client', 'jest-paypal') ? answer(200, { access_token: 'tok' }) : answer(401, {});
    if (method === 'POST' && pathname === '/v2/checkout/orders') {
      const u = JSON.parse(body).purchase_units[0];
      const p = { id: `PP${newId()}`, amount: u.amount.value, currency: u.amount.currency_code, state: 'open' };
      pages.set(p.id, p);
      return answer(200, { id: p.id, status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'self', href: 'x' }, { rel: 'payer-action', href: `https://paypal.com/${p.id}` }] });
    }
    const p = pages.get(pathname.split('/')[4]);
    if (pathname.endsWith('/capture')) {
      if (p.captured) return answer(422, { details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] });
      p.captured = true; captures += 1;
    }
    return answer(200, { id: p.id, status: p.captured ? 'COMPLETED' : p.state === 'paid' ? 'APPROVED' : 'CREATED', purchase_units: [{ payments: p.captured ? { captures: [{ id: `CAP${p.id}`, status: 'COMPLETED', amount: { value: p.amount, currency_code: p.currency } }] } : undefined }] });
  }
  if (host === 'secure.paytabs.com') {
    const b = JSON.parse(body);
    if (auth !== 'jest-paytabs' || b.profile_id !== 1234) return answer(401, { code: 1, message: 'Authentication failed' });
    if (pathname === '/payment/request') {
      const p = { id: `TST${newId()}`, amount: b.cart_amount, currency: b.cart_currency, own: b.cart_id, state: 'open' };
      pages.set(p.id, p);
      return answer(200, { tran_ref: p.id, redirect_url: `https://secure.paytabs.com/${p.id}` });
    }
    const p = pages.get(b.tran_ref);
    return answer(200, { tran_ref: p.id, tran_type: 'Sale', cart_id: p.own, cart_currency: p.currency, cart_amount: String(p.amount), ...(p.state === 'open' ? {} : { payment_result: { response_status: p.state === 'paid' ? 'A' : 'D' } }) });
  }
  if (host === 'secure.telr.com') {
    if (pathname === '/gateway/order.json') {
      const b = JSON.parse(body);
      if (b.store !== 777 || b.authkey !== 'jest-auth') return answer(200, { method: 'create', error: { message: 'E05:Not authorised', note: 'Invalid store or key' } });
      const p = { id: `TR${newId()}`, amount: Number(b.order.amount), currency: b.order.currency, own: b.order.cartid, state: 'open' };
      pages.set(p.id, p);
      return answer(200, { method: 'create', order: { ref: p.id, url: `https://secure.telr.com/${p.id}` } });
    }
    if (auth !== basic('777', 'jest-api')) return answer(401, { reason: 'Unauthorised' });
    const p = pages.get(pathname.split('/').pop());
    return answer(200, { ref: p.id, cartId: p.own, status: { open: 'PENDING', paid: 'PAID', failed: 'DECLINED' }[p.state], amount: { value: p.amount, currency: p.currency }, payments: p.state === 'paid' ? [{ status: 'A', reference: `PAY${p.id}` }] : [] });
  }
  throw new Error(`Unexpected address ${url}`);
};

beforeAll(async () => {
  global.fetch = jest.fn(fakeGateways);
  saved = await StoreAccount.findByPk(1, { raw: true });
  savedRows = await IntegrationSetting.findAll({ where: { provider: checkout.CUSTOMER_GATEWAYS }, raw: true });
  await IntegrationSetting.destroy({ where: { provider: checkout.CUSTOMER_GATEWAYS } });
  await applyRuntimeConfig();
  const code = `G${newId().slice(0, 6)}`.toUpperCase();
  location = await Location.create({ name: 'Gateway test', code, invoicePrefix: code });
  for (const role of ['admin', 'manager', 'customer', 'other']) {
    const user = await User.create({ phone: `9${crypto.randomInt(100000000, 999999999)}`, isVerified: true, role: role === 'other' ? 'customer' : role, name: `Gw ${role}`, locationId: role === 'manager' ? location.id : null });
    users[role] = user.id;
    tokens[role] = generateToken({ id: user.id, role: user.role });
  }
});

afterAll(async () => {
  global.fetch = realFetch;
  const ids = Object.values(users);
  await GatewayCheckout.destroy({ where: { userId: ids } });
  if (booking) {
    await Payment.destroy({ where: { bookingId: booking.id } });
    await BookingEvent.destroy({ where: { bookingId: booking.id } });
    await Invoice.destroy({ where: { bookingId: booking.id } });
    await booking.destroy();
  }
  await WalletTransaction.destroy({ where: { userId: ids } });
  await Wallet.destroy({ where: { userId: ids } });
  await IntegrationSetting.destroy({ where: { provider: checkout.CUSTOMER_GATEWAYS } });
  if (savedRows.length) await IntegrationSetting.bulkCreate(savedRows);
  const { country: c, arabicEnabled, billing, onTrial, period, paidUntil } = saved;
  await StoreAccount.update({ country: c, arabicEnabled, billing, onTrial, period, paidUntil }, { where: { id: 1 } });
  await AdminAuditLog.destroy({ where: { actorId: ids } });
  await User.destroy({ where: { id: ids } });
  await location.destroy();
  await sequelize.close();
});

const recharge = async (amount = 50) => (await call('post', '/api/v1/wallet/create-order', 'customer', { amount })).body.data;
const balance = async () => (await call('get', '/api/v1/wallet', 'customer')).body.data.balance;
const status = async (id, role = 'customer') => call('get', `/api/v1/payments/checkout/${id}`, role);

test('each country is offered its own gateways, and no others', async () => {
  const offered = { IN: ['razorpay'], AE: ['paytabs', 'telr', 'stripe'], SA: ['paytabs', 'telr'], QA: ['paytabs'], US: ['stripe', 'paypal'] };
  for (const [code, list] of Object.entries(offered)) {
    await country(code);
    expect((await call('get', OWNER, 'admin')).body.data.gateways.map((g) => g.provider)).toEqual(list);
  }
  await country('AE');
  for (const p of ['paypal', 'razorpay', 'platform_razorpay', 'twilio', 'bulksms']) {
    expect((await call('put', `${OWNER}/${p}`, 'admin', { enabled: false })).status).toBe(404);
    expect((await call('post', `${OWNER}/${p}/test`, 'admin', {})).status).toBe(404);
  }
  expect((await call('put', OWNER, 'admin', { enabled: false })).status).toBe(404); // the older address means Razorpay
  expect((await call('get', OWNER, 'manager')).status).toBe(403);
});

test('without a gateway the customer is told, and Razorpay is never used outside India', async () => {
  await country('AE');
  const res = await call('post', '/api/v1/wallet/create-order', 'customer', { amount: 50 });
  expect(res.status).toBe(503);
  expect((await request(app).get('/api/v1/onboarding/app-config')).body.data).toMatchObject({ country: 'AE', currency: 'AED', payment: { online: false, gateway: null } });
});

test('the owner\'s keys: complete, tested, hidden, one gateway at a time', async () => {
  await country('AE');
  expect((await call('put', `${OWNER}/telr`, 'admin', { enabled: true, environments: { test: { config: { storeId: '777' }, secrets: { authKey: 'jest-auth' } } } })).status).toBe(422);
  for (const p of ['stripe', 'paytabs', 'telr']) {
    const res = await connect(p);
    expect(res.status).toBe(200);
    expect((await call('post', `${OWNER}/${p}/test`, 'admin', { environment: 'test' })).body).toMatchObject({ success: true, data: { status: 'verified' } });
  }
  const view = await call('get', OWNER, 'admin');
  expect(JSON.stringify(view.body)).not.toMatch(/jest-|sk_test_jest/);
  expect(view.body.data.gateways.map((g) => [g.provider, g.enabled, g.inUse])).toEqual([['paytabs', false, false], ['telr', true, true], ['stripe', false, false]]);
  // Wrong keys say so, and a live key is needed for live
  await call('put', `${OWNER}/paytabs`, 'admin', { environments: { test: { secrets: { serverKey: 'wrong' } }, live: { config: { profileId: '1' }, secrets: { serverKey: 'x' } } } });
  expect((await call('post', `${OWNER}/paytabs/test`, 'admin', { environment: 'test' })).body.message).toMatch(/Authentication failed/);
  await call('put', `${OWNER}/stripe`, 'admin', { environments: { live: { secrets: { secretKey: 'sk_test_jestkey' } } } });
  expect((await call('post', `${OWNER}/stripe/test`, 'admin', { environment: 'live', enable: true })).body.message).toMatch(/not a live secret key/);
  expect((await call('get', OWNER, 'admin')).body.data.gateways.find((g) => g.inUse).provider).toBe('telr');
});

test.each([['AE', 'stripe', 'AED'], ['AE', 'paytabs', 'AED'], ['AE', 'telr', 'AED'], ['US', 'paypal', 'USD']])('%s, %s: a wallet recharge is added once, when the gateway says it is paid', async (code, provider, currency) => {
  await country(code);
  expect((await connect(provider)).status).toBe(200);
  expect((await request(app).get('/api/v1/onboarding/app-config')).body.data.payment).toEqual({ online: true, gateway: provider });
  const before = await balance();
  const p = await recharge(50.5);
  expect(p).toMatchObject({ gateway: provider, amount: 5050, currency });
  expect(p.checkoutUrl).toMatch(/^https:/);
  // The customer comes back without paying, or someone calls the callback: nothing is added
  expect((await request(app).get(`/api/v1/payments/checkout/${p.checkoutId}/return`)).text).toMatch(/Checking your payment/);
  await request(app).post(`/api/v1/payments/checkout/${p.checkoutId}/callback`).send({ payment_result: { response_status: 'A' } });
  expect((await status(p.checkoutId)).body.data.status).toBe('open');
  expect(await balance()).toBe(before);
  // Refused card, then another one on the same page
  const page = pages.get((await GatewayCheckout.findByPk(p.checkoutId)).reference);
  if (provider !== 'paypal') { page.state = 'failed'; expect((await status(p.checkoutId)).body.data.status).toBe('failed'); }
  page.state = 'paid';
  // The browser, the gateway and the app all at once
  await Promise.all([request(app).post(`/api/v1/payments/checkout/${p.checkoutId}/return`), request(app).post(`/api/v1/payments/checkout/${p.checkoutId}/callback`), status(p.checkoutId)]);
  expect((await status(p.checkoutId)).body.data).toMatchObject({ status: 'paid', purpose: 'wallet_recharge' });
  expect(await balance()).toBe(Math.round((before + 50.5) * 100) / 100);
  expect((await request(app).get(`/api/v1/payments/checkout/${p.checkoutId}/return`)).text).toMatch(/Payment received/);
  if (provider === 'paypal') expect(captures).toBe(1);
});

test('a payment belongs to its customer', async () => {
  await country('AE');
  await connect('stripe');
  const p = await recharge();
  expect((await status(p.checkoutId, 'other')).status).toBe(404);
  expect((await status('not-an-id')).status).toBe(404);
  expect((await request(app).get('/api/v1/payments/checkout/not-an-id/return')).status).toBe(404);
});

test('a different amount or currency is held for a look, not added', async () => {
  const before = await balance();
  for (const change of [{ amount: 100 }, { currency: 'usd' }]) {
    const p = await recharge();
    Object.assign(pages.get((await GatewayCheckout.findByPk(p.checkoutId)).reference), { state: 'paid', ...change });
    expect((await status(p.checkoutId)).body.data.status).toBe('review');
  }
  expect(await balance()).toBe(before);
});

test('an order paid on the page is paid and confirmed; the answer that never came is found by the timer', async () => {
  booking = await Booking.create({ userId: users.customer, locationId: location.id, orderNumber: `GW${newId()}`.toUpperCase(), status: 'pending', paymentMethod: 'card', paymentStatus: 'pending', subtotal: 120, total: 120, amountPaid: 0, pickupDate: '2030-01-01' });
  const res = await call('post', `/api/v1/bookings/${booking.id}/pay`, 'customer');
  expect(res.status).toBe(201);
  const { payment } = res.body.data;
  pages.get((await GatewayCheckout.findByPk(payment.checkoutId)).reference).state = 'paid';
  await checkout.settleOpen();
  await booking.reload();
  expect(booking).toMatchObject({ status: 'confirmed', paymentStatus: 'paid' });
  expect(Number(booking.amountPaid)).toBe(120);
  const rows = await Payment.findAll({ where: { bookingId: booking.id } });
  expect(rows.map((r) => [r.method, r.source, Number(r.amount)])).toEqual([['online', 'stripe', 120]]);
});

test('money is written in the store\'s currency', async () => {
  await country('AE');
  expect((await call('post', '/api/v1/wallet/create-order', 'customer', { amount: 0 })).text).toMatch(/AED 1/);
  await country('IN');
  expect((await call('post', '/api/v1/wallet/create-order', 'customer', { amount: 0 })).text).toMatch(/₹1/);
});

test('a gateway that is down gives the customer a plain message', async () => {
  await country('AE');
  await connect('stripe');
  global.fetch.mockImplementationOnce(async () => { throw new Error('down'); });
  const res = await call('post', '/api/v1/wallet/create-order', 'customer', { amount: 50 });
  expect(res.status).toBe(502);
  expect(res.body.message).toMatch(/not working right now/);
  expect(await GatewayCheckout.count({ where: { userId: users.customer, status: 'expired', reference: { [Op.is]: null } } })).toBe(1);
});
