/**
 * The customer app from the cart to a paid order, with the Razorpay keys the store owner entered in the store panel.
 * Razorpay is played by a stand-in that knows only the owner's keys, so a wrong or old key fails as it would there.
 * Runs against the database in .env (or DB_NAME) through the real Express app; what it makes is deleted in afterAll.
 *
 *   npx jest tests/integration/customer-app-journey.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { User, Category, Item, Location, Booking, BookingItem } = require('../../src/models');
const ServiceablePincodeModel = require('../../src/models/serviceable-pincode.model');
const ServiceablePincode = ServiceablePincodeModel.ServiceablePincode || ServiceablePincodeModel;
const { IntegrationSetting, BookingGarment, Invoice } = require('../../src/models/billing.model');
const integrations = require('../../src/services/integration.service');

jest.setTimeout(60000);
const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const PIN = `9${crypto.randomInt(10000, 99999)}`;
const KEYS = { keyId: `rzp_test_owner${RUN}`, keySecret: `owner-secret-${RUN}`, webhookSecret: `owner-hook-${RUN}` };
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
let store; let category; let shirt; let laundry; let address; let slot; let saved; const token = {}; const users = [];

const call = (who, method, path, body) => {
  const r = request(app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token[who]}`);
  return body ? r.send(body) : r;
};
const online = async () => (await request(app).get('/api/v1/onboarding/app-config')).body.data.payment;

/** Razorpay's side */
const razorpay = { orders: new Map(), up: true };
const realFetch = global.fetch;
const answer = (status, body) => ({ ok: status < 300, status, statusText: '', json: async () => body });
const standIn = async (url, { method = 'GET', headers = {}, body } = {}) => {
  if (!String(url).startsWith('https://api.razorpay.com/v1')) return realFetch(url, { method, headers, body });
  if (!razorpay.up) throw new Error('offline');
  const expected = `Basic ${Buffer.from(`${KEYS.keyId}:${KEYS.keySecret}`).toString('base64')}`;
  if (headers.Authorization !== expected) return answer(401, { error: { description: 'Authentication failed' } });
  const [, id] = String(url).match(/\/orders\/([^/?]+)$/) || [];
  if (id) return razorpay.orders.has(id) ? answer(200, razorpay.orders.get(id)) : answer(400, { error: { description: 'No such order' } });
  if (method === 'GET') return answer(200, { items: [] });
  const order = { id: `order_${crypto.randomBytes(7).toString('hex')}`, status: 'created', amount_paid: 0, ...JSON.parse(body) };
  razorpay.orders.set(order.id, order);
  return answer(200, order);
};
/** The customer pays in Razorpay's window: what the app gets back from it */
const pay = (payment) => {
  const order = razorpay.orders.get(payment.orderId);
  Object.assign(order, { status: 'paid', amount_paid: order.amount });
  const paymentId = `pay_${crypto.randomBytes(7).toString('hex')}`;
  return {
    razorpayOrderId: order.id, razorpayPaymentId: paymentId,
    razorpaySignature: crypto.createHmac('sha256', KEYS.keySecret).update(`${order.id}|${paymentId}`).digest('hex'),
  };
};
const place = async (paymentMethod, quantity = 2) => {
  expect((await call('customer', 'post', '/cart', { itemId: shirt.id, quantity })).status).toBeLessThan(300);
  const { date } = (await call('customer', 'get', `/bookings/available-dates?addressId=${address}`)).body.data[1];
  const slots = (await call('customer', 'get', `/bookings/time-slots?date=${date}&addressId=${address}`)).body.data;
  slot = slots.find((s) => s.available);
  return call('customer', 'post', '/bookings/confirm', { addressId: address, pickupDate: date, timeSlotId: slot.id, paymentMethod, disclaimerAccepted: true });
};

beforeAll(async () => {
  global.fetch = standIn;
  saved = await IntegrationSetting.findOne({ where: { provider: 'razorpay' }, raw: true });
  await IntegrationSetting.destroy({ where: { provider: 'razorpay' } });
  store = await Location.create({ name: `App ${RUN}`, code: `A${RUN}`, invoicePrefix: `A${RUN}`, city: 'Hyderabad', state: 'Telangana', isActive: true });
  await ServiceablePincode.create({ pincode: PIN, city: 'Hyderabad', state: 'Telangana', area: 'Test', locationId: store.id, isActive: true });
  for (const role of ['admin', 'customer', 'other']) {
    const u = await User.create({ name: `${role} ${RUN}`, role: role === 'other' ? 'customer' : role, phone: phone(), isVerified: true, isProfileComplete: true, isActive: true });
    users.push(u.id);
    token[role] = generateToken({ id: u.id, role: u.role });
  }
  category = await Category.create({ name: `App ${RUN}`, slug: `app-${RUN.toLowerCase()}`, isActive: true });
  shirt = await Item.create({ categoryId: category.id, name: `Shirt ${RUN}`, price: 45.5, isActive: true });
  laundry = await Item.create({ categoryId: category.id, name: `Laundry ${RUN}`, price: 89, perKg: true, isActive: true });
  const made = await call('customer', 'post', '/addresses', { fullName: 'Sara Ali', phone: phone(), addressLine: '12 Sample Road', city: 'Hyderabad', state: 'Telangana', pincode: PIN, label: 'Home', isDefault: true });
  expect(made.status).toBe(201);
  address = made.body.data.id;
});

afterAll(async () => {
  global.fetch = realFetch;
  const ids = (await Booking.findAll({ where: { userId: users }, attributes: ['id'] })).map((b) => b.id);
  await Invoice.destroy({ where: { bookingId: ids } });
  for (const table of ['garment_events', 'booking_events', 'payments']) await sequelize.query(`DELETE FROM ${table} WHERE booking_id IN (:ids)`, { replacements: { ids: [...ids, '11111111-1111-4111-8111-111111111111'] } }).catch(() => {});
  await BookingGarment.destroy({ where: { bookingId: ids } });
  await BookingItem.destroy({ where: { bookingId: ids } });
  await Booking.destroy({ where: { id: ids } });
  await IntegrationSetting.destroy({ where: { provider: 'razorpay' } });
  if (saved) await IntegrationSetting.create(saved);
  await integrations.applyRuntimeConfig();
  await Item.destroy({ where: { categoryId: category.id } });
  await category.destroy();
  await sequelize.query('DELETE FROM addresses WHERE user_id IN (:users)', { replacements: { users } });
  await ServiceablePincode.destroy({ where: { pincode: PIN } });
  await sequelize.query('DELETE FROM admin_audit_logs WHERE actor_id IN (:users)', { replacements: { users } }).catch(() => {});
  await User.destroy({ where: { id: users } }).catch(() => {});
  await store.destroy().catch(() => {});
  await sequelize.close();
});

test('cash on delivery: placed, seen by the customer and the store', async () => {
  const res = await place('cod');
  expect(res.status).toBe(201);
  const { booking, payment } = res.body.data;
  expect(payment).toBeNull();
  expect(booking).toMatchObject({ status: 'confirmed', paymentStatus: 'pending', subtotal: 91, location: { id: store.id } });
  expect((await call('customer', 'get', '/cart')).body.data.items).toEqual([]);
  expect((await call('customer', 'get', `/bookings/${booking.id}`)).body.data.items[0]).toMatchObject({ name: shirt.name, quantity: 2 });
  expect((await call('admin', 'get', `/bookings?search=${booking.orderNumber}`)).body.data.bookings.map((b) => b.id)).toContain(booking.id);
  expect((await call('other', 'get', `/bookings/${booking.id}`)).status).toBeGreaterThanOrEqual(403);
  expect((await call('customer', 'patch', `/bookings/${booking.id}/cancel`)).status).toBe(200);
});

test("the owner's keys, entered in the store panel, are what the app pays with", async () => {
  // Wrong keys: Razorpay refuses, the test says so, and live stays off
  const keys = (environment, secrets) => ({ environment, environments: { [environment]: { config: { keyId: KEYS.keyId }, secrets } } });
  const test = (environment, enable) => call('admin', 'post', '/admin/payment-gateway/razorpay/test', { environment, enable });
  await call('admin', 'put', '/admin/payment-gateway/razorpay', { ...keys('test', { keySecret: 'wrong', webhookSecret: KEYS.webhookSecret }), enabled: true });
  expect((await test('test')).body.message).toMatch(/rejected/);
  const refused = await place('upi');
  expect([refused.status, refused.body.message]).toEqual([502, 'Online payment is not working right now. Please try again, or choose another way to pay.']);
  await call('customer', 'delete', '/cart');

  // The right ones, test and then live: offered in the app at once
  await call('admin', 'put', '/admin/payment-gateway/razorpay', keys('test', { keySecret: KEYS.keySecret }));
  expect((await test('test')).status).toBe(200);
  await call('admin', 'put', '/admin/payment-gateway/razorpay', keys('live', { keySecret: KEYS.keySecret, webhookSecret: KEYS.webhookSecret }));
  expect((await test('live', true)).body.message).toMatch(/Live mode is on/);
  expect(await online()).toEqual({ online: true, gateway: 'razorpay' });

  const res = await place('upi');
  expect(res.status).toBe(201);
  const { booking, payment } = res.body.data;
  expect(payment).toMatchObject({ key: KEYS.keyId, amount: Math.round(booking.total * 100), currency: 'INR', gateway: 'razorpay' });
  expect(JSON.stringify(res.body)).not.toContain(KEYS.keySecret);
  expect(booking).toMatchObject({ status: 'pending', paymentStatus: 'pending' });

  // A made-up answer isn't believed; the real one makes the order paid, with its invoice
  const paid = pay(payment);
  expect((await call('customer', 'post', `/bookings/${booking.id}/verify-payment`, { ...paid, razorpaySignature: 'f'.repeat(64) })).status).toBe(400);
  const done = await call('customer', 'post', `/bookings/${booking.id}/verify-payment`, paid);
  expect(done.body.data).toMatchObject({ status: 'confirmed', paymentStatus: 'paid', balanceDue: 0 });
  expect(done.body.data.invoiceNumber).toBeTruthy();
  const link = (await call('customer', 'get', `/bookings/${booking.id}/invoice-link`)).body.data.url;
  const { pathname, search } = new URL(link);
  expect((await request(app).get(pathname + search)).status).toBe(200);
  // Pressing pay again takes nothing more
  expect((await call('customer', 'post', `/bookings/${booking.id}/pay`)).status).toBe(409);
});

test('a payment that was closed: paid later from the order, and confirmed by Razorpay even if the app is gone', async () => {
  const { booking } = (await place('upi')).body.data;
  const again = await call('customer', 'post', `/bookings/${booking.id}/pay`);
  expect(again.status).toBe(201);
  const paid = pay(again.body.data.payment);
  const order = razorpay.orders.get(paid.razorpayOrderId);
  const raw = JSON.stringify({ event: 'order.paid', payload: { payment: { entity: { id: paid.razorpayPaymentId, amount: order.amount, currency: 'INR', status: 'captured', order_id: order.id, method: 'upi' } }, order: { entity: order } } });
  const hook = (secret) => request(app).post('/api/v1/payments/razorpay/webhook').set('Content-Type', 'application/json').set('X-Razorpay-Event-Id', `evt_${paid.razorpayPaymentId}`)
    .set('X-Razorpay-Signature', crypto.createHmac('sha256', secret).update(raw).digest('hex')).send(raw);
  expect((await hook('someone-else')).status).toBeGreaterThanOrEqual(400);
  expect((await hook(KEYS.webhookSecret)).status).toBe(200);
  expect((await call('customer', 'get', `/bookings/${booking.id}`)).body.data).toMatchObject({ status: 'confirmed', paymentStatus: 'paid' });
  // The app coming back later is told the same, and nothing is added twice
  expect((await call('customer', 'post', `/bookings/${booking.id}/verify-payment`, paid)).body.data.paymentStatus).toBe('paid');
});

test('Razorpay down or switched off: a plain message, and the cart is still there', async () => {
  razorpay.up = false;
  const down = await place('upi', 1);
  razorpay.up = true;
  expect(down.status).toBe(502);
  expect((await call('customer', 'get', '/cart')).body.data.items).toHaveLength(1);
  await call('admin', 'put', '/admin/payment-gateway/razorpay', { enabled: false });
  const now = await online();
  if (!now.online) expect((await place('upi', 1)).status).toBe(503); // unless .env has keys of its own
  await call('customer', 'delete', '/cart');
});

test('a scheduled pickup, billed by weight at the store: the customer sees the weight and the clothes', async () => {
  const { date } = (await call('customer', 'get', `/pickups/dates?addressId=${address}`)).body.data.dates.find((d) => d.available);
  const { slots } = (await call('customer', 'get', `/pickups/slots?date=${date}&addressId=${address}`)).body.data;
  const made = await call('customer', 'post', '/pickups', { addressId: address, pickupDate: date, timeSlotId: slots.find((s) => s.available).id, paymentMethod: 'cod', policyAccepted: true });
  expect(made.status).toBe(201);
  const { id } = made.body.data.booking || made.body.data;
  await Booking.update({ status: 'picked_up' }, { where: { id } });
  const bill = await call('admin', 'put', `/admin/bookings/${id}/bill`, { items: [{ itemId: laundry.id, quantity: 1, kg: 2.8, pieces: 9 }] });
  expect(bill.status).toBe(200);
  const order = (await call('customer', 'get', `/bookings/${id}`)).body.data;
  const [line] = order.items;
  expect([Number(line.kg), Number(line.kgRate), line.pieces, Number(line.lineTotal)]).toEqual([2.8, 89, 9, 249.2]);
});
