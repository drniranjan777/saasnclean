/**
 * Enhancement acceptance tests TC01–TC14 (garments, receiving, invoices, payments, tags, webhooks, OTP).
 *
 * Runs against the development database through the real Express app (supertest, no network listener).
 * Every row it creates belongs to two throw-away stores, a few throw-away users and test webhook events,
 * and is deleted in afterAll. Existing data is only read.
 *
 *   npx jest tests/integration/enhancement.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const env = require('../../src/config/env');
const paymentConfig = require('../../src/config/payment');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const {
  User, Address, Wallet, CartItem, Item, Location, ServiceablePincode, Booking, BookingItem,
} = require('../../src/models');
const { Service, Invoice, Payment, BookingGarment, GarmentEvent, AuthAuditLog } = require('../../src/models/billing.model');
const { hashOtp } = require('../../src/services/sms.service');
const { generateOrderNumber } = require('../../src/utils/helpers');
const paymentService = require('../../src/services/payment.service');
const otpSettings = require('../../src/services/otp-settings.service');

jest.setTimeout(120000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase(); // e.g. 4F1A2C
const API = '/api/v1';
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;
const pathOf = (url) => { const u = new URL(url); return u.pathname + u.search; };
const money = (v) => Math.round(Number(v) * 100) / 100;

const ctx = {
  users: [], locations: [], pincodes: [], webhookEvents: [],
};
let admin; let adminToken; let manager2Token; let driver; let driverToken; let customer; let customerToken; let other; let otherToken;
let loc1; let loc2; let address; let shirt; let trousers; let dryClean;

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const as = (token) => ({
  get: (p) => request(app).get(API + p).set(auth(token)),
  post: (p, b) => request(app).post(API + p).set(auth(token)).send(b || {}),
  put: (p, b) => request(app).put(API + p).set(auth(token)).send(b || {}),
  patch: (p, b) => request(app).patch(API + p).set(auth(token)).send(b || {}),
  del: (p, b) => request(app).delete(API + p).set(auth(token)).send(b || {}),
});

const makeUser = async (fields) => {
  const user = await User.create({ phone: phone(), isVerified: true, isProfileComplete: true, ...fields });
  ctx.users.push(user.id);
  return user;
};

/** Book an app order from the cart through the real API */
const appOrder = async (paymentMethod, lines = [[trousers.id, 2]]) => {
  for (const [itemId, quantity] of lines) await CartItem.create({ userId: customer.id, itemId, quantity });
  const c = as(customerToken);
  const dates = await c.get(`/bookings/available-dates?addressId=${address.id}`);
  expect(dates.status).toBe(200);
  for (const d of dates.body.data) {
    const slots = await c.get(`/bookings/time-slots?date=${d.date}&addressId=${address.id}`);
    const slot = (slots.body.data || []).find(s => s.available);
    if (!slot) continue;
    const res = await c.post('/bookings/confirm', { addressId: address.id, pickupDate: d.date, timeSlotId: slot.id, paymentMethod, disclaimerAccepted: true });
    return res;
  }
  throw new Error('No bookable slot for the test store');
};

/** Create an order row directly (for cases that need a specific starting state) */
const rawBooking = async (fields, items = []) => {
  const booking = await Booking.create({
    orderNumber: await generateOrderNumber(), userId: customer.id, locationId: loc1.id, addressId: address.id,
    customerName: 'Test Customer', customerPhone: customer.phone, paymentMethod: 'cod', paymentStatus: 'pending', ...fields,
  });
  for (const it of items) await BookingItem.create({ bookingId: booking.id, ...it });
  return booking;
};

const signWebhook = (raw) => crypto.createHmac('sha256', paymentConfig.webhookSecret).update(raw).digest('hex');
const sendWebhook = (event, { eventId, signature } = {}) => {
  const raw = JSON.stringify(event);
  const id = eventId || `evt_test_${RUN}_${crypto.randomBytes(4).toString('hex')}`;
  ctx.webhookEvents.push(id);
  return request(app).post(`${API}/payments/razorpay/webhook`)
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Event-Id', id)
    .set('X-Razorpay-Signature', signature || signWebhook(raw))
    .send(raw);
};
const capture = (bookingId, paymentId, amountPaise) => ({
  event: 'order.paid',
  payload: {
    payment: { entity: { id: paymentId, amount: amountPaise, currency: 'INR', status: 'captured', order_id: `order_test_${RUN}`, method: 'upi' } },
    order: { entity: { id: `order_test_${RUN}`, notes: { purpose: 'booking', bookingId } } },
  },
});

const savedWebhookSecret = paymentConfig.webhookSecret;

// The static test OTP (Super Admin → OTP & SMS) is a setting in the shared database: keep these OTP tests
// independent of it (otp-settings.test.js covers it)
let staticOtpSpy;
beforeAll(() => { staticOtpSpy = jest.spyOn(otpSettings, 'staticCodeFor').mockResolvedValue(null); });
afterAll(() => { staticOtpSpy.mockRestore(); });

beforeAll(async () => {
  admin = await User.findOne({ where: { role: 'admin', isActive: true } });
  if (!admin) throw new Error('The dev database needs an active admin user');
  adminToken = generateToken({ id: admin.id, role: 'admin' });

  const pin1 = `9${crypto.randomInt(10000, 99999)}`;
  const pin2 = `9${crypto.randomInt(10000, 99999)}`;
  loc1 = await Location.create({ name: `Test Store ${RUN}`, code: `T${RUN}`, invoicePrefix: `T${RUN}`, pincode: pin1, city: 'Hyderabad', state: 'Telangana', isActive: true, pickupEnabled: true });
  loc2 = await Location.create({ name: `Other Store ${RUN}`, code: `U${RUN}`, invoicePrefix: `U${RUN}`, pincode: pin2, city: 'Hyderabad', state: 'Telangana', isActive: true, pickupEnabled: true });
  ctx.locations.push(loc1.id, loc2.id);
  for (const [pin, loc] of [[pin1, loc1], [pin2, loc2]]) {
    const sp = await ServiceablePincode.create({ pincode: pin, city: 'Hyderabad', state: 'Telangana', isActive: true, minimumOrder: 0, locationId: loc.id });
    ctx.pincodes.push(sp.id);
  }

  customer = await makeUser({ role: 'customer', name: 'Test Customer' });
  customerToken = generateToken({ id: customer.id, role: 'customer' });
  other = await makeUser({ role: 'customer', name: 'Other Customer' });
  otherToken = generateToken({ id: other.id, role: 'customer' });
  driver = await makeUser({ role: 'driver', name: 'Test Partner', locationId: loc1.id });
  driverToken = generateToken({ id: driver.id, role: 'driver' });
  const manager2 = await makeUser({ role: 'manager', name: 'Other Manager', locationId: loc2.id });
  manager2Token = generateToken({ id: manager2.id, role: 'manager' });

  address = await Address.create({ userId: customer.id, fullName: 'Test Customer', phone: customer.phone, addressLine: '1 Test Road', city: 'Hyderabad', state: 'Telangana', pincode: pin1, isDefault: true });
  await Wallet.create({ userId: customer.id, balance: 5000 });

  shirt = await Item.findOne({ where: { name: 'Shirt', isActive: true } }) || await Item.findOne({ where: { isActive: true } });
  trousers = await Item.findOne({ where: { name: 'Trousers', isActive: true } }) || shirt;
  dryClean = await Service.findOne({ where: { code: 'DRY_CLEAN' } });

  paymentConfig.webhookSecret = `whsec_test_${RUN}_${crypto.randomBytes(8).toString('hex')}`;
});

afterAll(async () => {
  paymentConfig.webhookSecret = savedWebhookSecret;
  const q = (sql, replacements) => sequelize.query(sql, { replacements });
  const { users, locations } = ctx;
  const bookingIds = (await sequelize.query(
    'SELECT id FROM bookings WHERE location_id IN (:locations) OR user_id IN (:users)',
    { replacements: { locations, users }, type: sequelize.QueryTypes.SELECT },
  )).map(r => r.id);
  if (bookingIds.length) {
    await q('DELETE FROM payments WHERE booking_id IN (:bookingIds)', { bookingIds });
    await q('UPDATE invoices SET supersedes_id = NULL WHERE booking_id IN (:bookingIds)', { bookingIds });
    await q('DELETE FROM invoices WHERE booking_id IN (:bookingIds)', { bookingIds });
    await q('DELETE FROM reviews WHERE booking_id IN (:bookingIds)', { bookingIds });
    await q('DELETE FROM bookings WHERE id IN (:bookingIds)', { bookingIds });
  }
  if (ctx.webhookEvents.length) await q("DELETE FROM payment_webhook_events WHERE provider = 'razorpay' AND event_id IN (:ids)", { ids: ctx.webhookEvents });
  await q('DELETE FROM auth_audit_logs WHERE user_id IN (:users)', { users });
  await q('DELETE FROM wallet_transactions WHERE user_id IN (:users)', { users });
  await q('DELETE FROM notifications WHERE user_id IN (:users)', { users });
  await q('DELETE FROM booking_events WHERE actor_id IN (:users)', { users });
  await q('DELETE FROM users WHERE id IN (:users)', { users });
  await q('DELETE FROM serviceable_pincodes WHERE id IN (:ids)', { ids: ctx.pincodes });
  await q('DELETE FROM invoice_settings WHERE location_id IN (:locations)', { locations });
  await q('DELETE FROM locations WHERE id IN (:locations)', { locations });
  await sequelize.close();
});

// Shared between the cases (they run in order)
const S = {};

describe('TC01 Online order invoice', () => {
  test('cash-on-delivery app order gets an invoice as soon as it is confirmed', async () => {
    const res = await appOrder('cod');
    expect(res.status).toBe(201);
    const booking = res.body.data.booking || res.body.data;
    S.codOrder = booking.id;
    expect(res.body.data.invoiceNumber || booking.invoiceNumber).toMatch(new RegExp(`^T${RUN}`));

    const inv = await as(customerToken).get(`/bookings/${booking.id}/invoice`);
    expect(inv.status).toBe(200);
    const invoice = inv.body.data.invoice || inv.body.data;
    expect(invoice.status).toBe('issued');
    expect(money(invoice.total)).toBe(money(booking.total));
    expect(money(invoice.taxableAmount) + money(invoice.taxTotal) + money(invoice.roundOff)).toBeCloseTo(money(invoice.total), 2);
    expect(invoice.payment.balanceDue).toBe(money(booking.total));
  });

  test('wallet order is paid, recorded in the ledger and invoiced', async () => {
    const res = await appOrder('wallet');
    expect(res.status).toBe(201);
    const booking = res.body.data.booking || res.body.data;
    S.walletOrder = booking.id;
    const row = await Booking.findByPk(booking.id);
    expect(row.paymentStatus).toBe('paid');
    expect(money(row.amountPaid)).toBe(money(row.total));
    const payments = await Payment.findAll({ where: { bookingId: row.id } });
    expect(payments).toHaveLength(1);
    expect(payments[0].method).toBe('wallet');
    const invoice = await Invoice.findOne({ where: { bookingId: row.id, status: 'issued' } });
    expect(invoice).not.toBeNull();
    expect(invoice.invoiceNumber).toBe(row.invoiceNumber);
  });

  test('UPI order waits for payment: no invoice until it is paid', async () => {
    // The Razorpay order is created through the gateway API; the dev keys are placeholders, so it is stubbed here
    const spy = jest.spyOn(paymentService, 'createOrder').mockImplementation(async ({ amount, notes }) => ({
      id: `order_test_${RUN}`, amount: Math.round(amount * 100), currency: 'INR', notes,
    }));
    const res = await appOrder('upi');
    spy.mockRestore();
    expect(res.body.data.payment.id).toBe(`order_test_${RUN}`);
    expect(res.status).toBe(201);
    const booking = res.body.data.booking || res.body.data;
    S.upiOrder = booking.id;
    expect(await Invoice.count({ where: { bookingId: booking.id } })).toBe(0);
    const gen = await as(adminToken).post(`/admin/bookings/${booking.id}/invoice`);
    expect(gen.status).toBe(409);
  });

  test('generating again returns the same invoice (idempotent)', async () => {
    const a = await as(adminToken).post(`/admin/bookings/${S.codOrder}/invoice`);
    const b = await as(adminToken).post(`/admin/bookings/${S.codOrder}/invoice`);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.data.created).toBe(false);
    expect(a.body.data.invoice.invoiceNumber).toBe(b.body.data.invoice.invoiceNumber);
    expect(await Invoice.count({ where: { bookingId: S.codOrder } })).toBe(1);
  });

  test('recovery: an older order without an invoice is listed and backfilled', async () => {
    const legacy = await rawBooking({ status: 'confirmed', orderType: 'online', subtotal: 120, total: 120, paymentMethod: 'cod' },
      [{ itemId: trousers.id, name: trousers.name, quantity: 2, price: 60, lineTotal: 120 }]);
    S.legacyOrder = legacy.id;
    const missing = await as(adminToken).get('/admin/invoices/missing');
    expect(missing.status).toBe(200);
    expect(missing.body.data.orders.map(o => o.id)).toContain(legacy.id);
    const fill = await as(adminToken).post('/admin/invoices/backfill', { bookingIds: [legacy.id] });
    expect(fill.status).toBe(200);
    expect(fill.body.data.results).toEqual([expect.objectContaining({ bookingId: legacy.id, created: true })]);
    const inv = await Invoice.findOne({ where: { bookingId: legacy.id } });
    expect(money(inv.total)).toBe(120);
  });

  test('a customer gets a print link for their own invoice only', async () => {
    const own = await as(customerToken).get(`/bookings/${S.codOrder}/invoice-link`);
    expect(own.status).toBe(200);
    const page = await request(app).get(pathOf(own.body.data.url));
    expect(page.status).toBe(200);
    expect(page.headers['content-security-policy']).toMatch(/script-src 'nonce-/);
    const theirs = await as(otherToken).get(`/bookings/${S.codOrder}/invoice-link`);
    expect(theirs.status).toBe(404);
  });
});

describe('TC02 Pickup with dry cleaning: 3 shirts and 2 trousers', () => {
  test('customer books a pickup and the store assigns the partner', async () => {
    const c = as(customerToken);
    const dates = await c.get(`/pickups/dates?addressId=${address.id}`);
    expect(dates.status).toBe(200);
    let created;
    for (const d of dates.body.data.dates.filter(x => x.available)) {
      const slots = await c.get(`/pickups/slots?date=${d.date}&addressId=${address.id}`);
      const slot = slots.body.data.slots.find(s => s.status === 'available');
      if (!slot) continue;
      created = await c.post('/pickups', { addressId: address.id, pickupDate: d.date, timeSlotId: slot.id, paymentMethod: 'cod', idempotencyKey: `pickup-${RUN}` });
      break;
    }
    expect(created.status).toBe(201);
    S.pickup = (created.body.data.booking || created.body.data).id;
    const assign = await as(adminToken).post(`/admin/bookings/${S.pickup}/assign-driver`, { driverId: driver.id });
    expect(assign.status).toBe(200);
  });

  test('the partner app lists services (with Dry Cleaning) and garments without prices', async () => {
    const res = await as(driverToken).get('/drivers/catalogue');
    expect(res.status).toBe(200);
    expect(res.body.data.services.map(s => s.code)).toEqual(expect.arrayContaining(['LAUNDRY', 'DRY_CLEAN']));
    expect(res.body.data.items.length).toBeGreaterThan(0);
    expect(res.body.data.items[0]).not.toHaveProperty('price');
  });

  test('the partner records 3 shirts and 2 trousers for dry cleaning; prices sent by the app are ignored', async () => {
    const d = as(driverToken);
    const body = {
      items: [
        { itemId: shirt.id, serviceId: dryClean.id, quantity: 3, remarks: 'Collar stain on one', price: 1 },
        { itemId: trousers.id, serviceId: dryClean.id, quantity: 2, price: 1 },
      ],
    };
    const res = await d.put(`/drivers/orders/${S.pickup}/pickup-items`, body);
    expect(res.status).toBe(200);
    const again = await d.put(`/drivers/orders/${S.pickup}/pickup-items`, body); // a repeated tap gives the same result
    expect(again.status).toBe(200);
    const items = await BookingItem.findAll({ where: { bookingId: S.pickup } });
    const byItem = Object.fromEntries(items.map(i => [i.itemId, i]));
    expect(byItem[shirt.id].pickupQuantity).toBe(3);
    expect(byItem[trousers.id].pickupQuantity).toBe(2);
    expect(byItem[shirt.id].serviceId).toBe(dryClean.id);
    expect(items.every(i => money(i.price) !== 1)).toBe(true);
    const booking = await Booking.findByPk(S.pickup);
    expect(booking.orderSource).toBe('pickup');

    const picked = await d.patch(`/drivers/orders/${S.pickup}/status`, { status: 'picked_up', itemCount: 5 });
    expect(picked.status).toBe(200);
  });

  test('another partner cannot record items on this pickup', async () => {
    const stranger = await makeUser({ role: 'driver', name: 'Other Partner', locationId: loc1.id });
    const res = await as(generateToken({ id: stranger.id, role: 'driver' })).put(`/drivers/orders/${S.pickup}/pickup-items`, { items: [{ itemId: shirt.id, quantity: 9 }] });
    expect(res.status).toBe(404);
  });

  test('the partner edits the pickup before handing it over; the store sees the latest count and the earlier note', async () => {
    const d = as(driverToken);
    const lines = (shirts) => ({ items: [{ itemId: shirt.id, serviceId: dryClean.id, quantity: shirts }, { itemId: trousers.id, serviceId: dryClean.id, quantity: 2 }] });
    const mine = async () => (await d.get('/drivers/my-orders')).body.data.find(o => o.id === S.pickup);

    // One more shirt found in the bag
    expect((await d.put(`/drivers/orders/${S.pickup}/pickup-items`, lines(4))).status).toBe(200);
    expect((await d.patch(`/drivers/orders/${S.pickup}/status`, { status: 'picked_up', itemCount: 6, note: 'One more shirt in the bag' })).status).toBe(200);
    expect(await mine()).toMatchObject({ status: 'picked_up', pickupCount: 6 });

    // Corrected back to 3 shirts, without repeating the note
    expect((await d.put(`/drivers/orders/${S.pickup}/pickup-items`, lines(3))).status).toBe(200);
    expect((await d.patch(`/drivers/orders/${S.pickup}/status`, { status: 'picked_up', itemCount: 5 })).status).toBe(200);
    expect(await mine()).toMatchObject({ status: 'picked_up', pickupCount: 5 });
    const sheet = await as(adminToken).get(`/admin/receiving/${S.pickup}`);
    expect(sheet.body.data.pickupReport).toMatchObject({ count: 5, note: 'One more shirt in the bag', edited: true });
  });
});

describe('TC03 Branch receiving', () => {
  test('matching count: verified and moved to the store', async () => {
    const sheet = await as(adminToken).get(`/admin/receiving/${S.pickup}`);
    expect(sheet.status).toBe(200);
    const lines = sheet.body.data.items.map(i => ({ bookingItemId: i.id, receivedQuantity: i.expected, condition: 'good' }));
    expect(sheet.body.data.items.map(i => i.expected).sort()).toEqual([2, 3]);
    const res = await as(adminToken).post(`/admin/receiving/${S.pickup}/verify`, { lines });
    expect(res.status).toBe(200);
    expect(res.body.data.verificationStatus).toBe('verified');
    expect(res.body.data.status).toBe('in_process');
    const again = await as(adminToken).post(`/admin/receiving/${S.pickup}/verify`, { lines });
    expect(again.status).toBe(409);
    // Once the store has the clothes, the partner can't change the pickup any more
    const late = await as(driverToken).put(`/drivers/orders/${S.pickup}/pickup-items`, { items: [{ itemId: shirt.id, serviceId: dryClean.id, quantity: 9 }] });
    expect(late.status).toBe(409);
  });

  test('mismatch: a reason is required, approval is required before pricing, and the original counts are kept', async () => {
    const b = await rawBooking({ status: 'picked_up', orderType: 'online', bookingType: 'bulk_pickup', orderSource: 'pickup', driverId: driver.id },
      [{ itemId: shirt.id, name: shirt.name, quantity: 0, price: 0, lineTotal: 0, pickupQuantity: 3 }]);
    S.mismatch = b.id;
    const item = await BookingItem.findOne({ where: { bookingId: b.id } });
    const noReason = await as(adminToken).post(`/admin/receiving/${b.id}/verify`, { lines: [{ bookingItemId: item.id, receivedQuantity: 2 }] });
    expect(noReason.status).toBe(422);
    const res = await as(adminToken).post(`/admin/receiving/${b.id}/verify`, {
      lines: [{ bookingItemId: item.id, receivedQuantity: 2, reason: 'Customer kept one shirt' }],
      extra: [{ itemId: trousers.id, name: trousers.name, receivedQuantity: 1, reason: 'Not on the pickup list', condition: 'torn hem' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.verificationStatus).toBe('discrepancy');
    expect(res.body.data.lines.filter(l => l.difference !== 0)).toHaveLength(2);
    const kept = await BookingItem.findByPk(item.id);
    expect(kept.pickupQuantity).toBe(3);
    expect(kept.receivedQuantity).toBe(2);

    const exp = await as(adminToken).post(`/admin/bookings/${b.id}/garments/expand`);
    expect(exp.status).toBe(201);
    expect(exp.body.data.garments).toHaveLength(3); // 2 shirts + 1 extra trouser
    const blocked = await as(adminToken).post(`/admin/bookings/${b.id}/finalize-pricing`);
    expect(blocked.status).toBe(409);
    const ok = await as(adminToken).post(`/admin/receiving/${b.id}/approve`, { note: 'Checked with customer' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.verificationStatus).toBe('approved');
    const fin = await as(adminToken).post(`/admin/bookings/${b.id}/finalize-pricing`);
    expect(fin.status).toBe(200);
  });
});

describe('TC05 Clone, duplicate and remove before finalization', () => {
  test('expand the pickup into 5 individual garments with unique tags', async () => {
    const res = await as(adminToken).post(`/admin/bookings/${S.pickup}/garments/expand`);
    expect(res.status).toBe(201);
    const list = res.body.data.garments;
    expect(list).toHaveLength(5);
    expect(new Set(list.map(g => g.tagNumber)).size).toBe(5);
    expect(list.every(g => g.tagNumber.includes(`T${RUN}`))).toBe(true);
    S.garments = list;
    const again = await as(adminToken).post(`/admin/bookings/${S.pickup}/garments/expand`);
    expect(again.body.data.garments).toHaveLength(5); // already listed: nothing added
  });

  test('clone copies the attributes; duplicate copies category, service and price only', async () => {
    const first = S.garments[0];
    await as(adminToken).patch(`/admin/garments/${first.id}`, { color: 'Blue', brand: 'Arrow', remarks: 'Collar stain' });
    const cl = await as(adminToken).post(`/admin/garments/${first.id}/clone`, { mode: 'clone', count: 1 });
    expect(cl.status).toBe(201);
    const du = await as(adminToken).post(`/admin/garments/${first.id}/clone`, { mode: 'duplicate', count: 1 });
    expect(du.status).toBe(201);
    const list = du.body.data.garments;
    expect(list).toHaveLength(7);
    const [cloned, dup] = list.slice(-2);
    expect(cloned.color).toBe('Blue');
    expect(cloned.brand).toBe('Arrow');
    expect(cloned.clonedFromId).toBe(first.id);
    expect(dup.color).toBeNull();
    expect(dup.serviceId).toBe(first.serviceId);
    expect(new Set(list.map(g => g.tagNumber)).size).toBe(7);

    for (const g of [cloned, dup]) {
      const rm = await as(adminToken).del(`/admin/garments/${g.id}`, { reason: 'Test copy' });
      expect(rm.status).toBe(200);
    }
    const events = await GarmentEvent.findAll({ where: { bookingId: S.pickup, type: 'removed' } });
    expect(events).toHaveLength(2);
  });
});

describe('TC04 Individual pricing 50 + 60 + 80 = 190', () => {
  test('price each garment, finalize, and the invoice follows', async () => {
    const shirts = S.garments.filter(g => g.itemId === shirt.id);
    const trs = S.garments.filter(g => g.itemId === trousers.id);
    expect(shirts).toHaveLength(3);
    const plan = [[shirts[0], 50], [shirts[1], 60], [shirts[2], 80], [trs[0], 100], [trs[1], 100]];
    const expectedChanges = plan.filter(([g, price]) => Number(g.price) !== price).length;
    for (const [g, price] of plan) {
      const r = await as(adminToken).patch(`/admin/garments/${g.id}`, { price, reason: 'Priced at counter' });
      expect(r.status).toBe(200);
    }
    const board = await as(adminToken).get(`/admin/bookings/${S.pickup}/garments`);
    const priced = board.body.data.garments.filter(g => g.itemId === shirt.id).reduce((s, g) => s + Number(g.lineTotal), 0);
    expect(priced).toBe(190);

    const fin = await as(adminToken).post(`/admin/bookings/${S.pickup}/finalize-pricing`);
    expect(fin.status).toBe(200);
    const b = fin.body.data.booking;
    expect(b.pricingStatus).toBe('finalized');
    expect(b.subtotal).toBe(390);
    expect(b.total).toBe(money(390 - b.discount + b.deliveryFee));
    expect(fin.body.data.invoice).not.toBeNull();
    const invoice = await Invoice.findOne({ where: { bookingId: S.pickup, status: 'issued' } });
    expect(money(invoice.total)).toBe(b.total);
    expect(invoice.totalGarments).toBe(5);
    expect(invoice.lines.reduce((s, l) => s + Number(l.lineTotal), 0)).toBe(390);
    expect(invoice.lines.find(l => Number(l.unitPrice) === 100).quantity).toBe(2);
    const changes = await GarmentEvent.count({ where: { bookingId: S.pickup, type: 'price_change' } });
    expect(changes).toBe(expectedChanges);
  });

  test('after finalization garments cannot be re-priced or cloned until pricing is reopened', async () => {
    const g = S.garments[0];
    expect((await as(adminToken).patch(`/admin/garments/${g.id}`, { price: 10 })).status).toBe(409);
    expect((await as(adminToken).post(`/admin/garments/${g.id}/clone`, {})).status).toBe(409);
    expect((await as(adminToken).patch(`/admin/garments/${g.id}`, { remarks: 'Button loose' })).status).toBe(200); // notes are fine
  });

  test('a correction re-issues the invoice as a new revision with a new number', async () => {
    const before = await Invoice.findOne({ where: { bookingId: S.pickup, status: 'issued' } });
    expect((await as(adminToken).post(`/admin/bookings/${S.pickup}/reopen-pricing`, { reason: 'Customer asked for express' })).status).toBe(200);
    await as(adminToken).patch(`/admin/garments/${S.garments[0].id}`, { extraCharges: 20, reason: 'Express' });
    const fin = await as(adminToken).post(`/admin/bookings/${S.pickup}/finalize-pricing`);
    expect(fin.status).toBe(200);
    const all = await Invoice.findAll({ where: { bookingId: S.pickup }, order: [['revision', 'ASC']] });
    expect(all).toHaveLength(2);
    expect(all[0].id).toBe(before.id);
    expect(all[0].status).toBe('cancelled');
    expect(all[1].status).toBe('issued');
    expect(all[1].revision).toBe(2);
    expect(all[1].invoiceNumber).not.toBe(all[0].invoiceNumber);
    expect(money(all[1].total)).toBe(money(Number(before.total) + 20));
  });
});

describe('TC06 POS standard and individual pricing', () => {
  test('mixed bill: 2 trousers × 60 standard + shirts 50/60/80 individual = 310 + 18% GST', async () => {
    const key = `pos-${RUN}-a1b2c3d4`;
    const body = {
      locationId: loc1.id, customerName: 'Walk In', customerPhone: phone(), paymentMethod: 'cod', paymentMethodDetail: 'Cash', idempotencyKey: key,
      items: [
        { itemId: trousers.id, name: 'Trousers', quantity: 2, price: 60 },
        { itemId: shirt.id, name: 'Shirt', pricingMode: 'individual', garments: [{ price: 50 }, { price: 60, color: 'White' }, { price: 80, remarks: 'Silk' }] },
      ],
    };
    const res = await as(adminToken).post('/admin/pos/create-order', body);
    expect(res.status).toBe(201);
    const d = res.body.data;
    S.pos = d.booking.id;
    expect(money(d.booking.subtotal)).toBe(310);
    expect(money(d.booking.gstAmount)).toBe(55.8);
    expect(money(d.booking.cgst) + money(d.booking.sgst)).toBe(55.8);
    expect(money(d.booking.total)).toBe(365.8);
    expect(d.garments).toHaveLength(5);
    expect(new Set(d.garments.map(g => g.tagNumber)).size).toBe(5);
    expect(d.invoiceId).toBeTruthy();
    expect(d.invoiceNumber).toMatch(new RegExp(`^T${RUN}`));
    expect(d.links.invoice).toContain('/print/invoice/');
    expect(d.links.tags).toContain('/print/tags/');
    expect(d.payment.balanceDue).toBe(0);
    expect(d.booking.paymentStatus).toBe('paid');
    expect(d.barcodes.length).toBe(d.booking.items.length); // the old receipt fields are still there
    const invoice = await Invoice.findByPk(d.invoiceId);
    expect(invoice.invoiceNumber).toBe(d.invoiceNumber);
    expect(money(invoice.total)).toBe(365.8);
    expect(money(invoice.taxableAmount)).toBe(310);

    const repeat = await as(adminToken).post('/admin/pos/create-order', body);
    expect(repeat.status).toBe(200);
    expect(repeat.body.data.booking.id).toBe(S.pos);
    expect(await Booking.count({ where: { idempotencyKey: key } })).toBe(1);
  });

  test('paise math and part payment: 3 × 33.33 = 99.99, GST 18.00, advance 50', async () => {
    const res = await as(adminToken).post('/admin/pos/create-order', {
      locationId: loc1.id, customerName: 'Walk In 2', customerPhone: phone(), paymentMethod: 'cod', amountReceived: 50,
      items: [{ name: 'Saree', pricingMode: 'individual', garments: [{ price: 33.33 }, { price: 33.33 }, { price: 33.33 }] }],
    });
    expect(res.status).toBe(201);
    const b = res.body.data.booking;
    expect(money(b.subtotal)).toBe(99.99);
    expect(money(b.gstAmount)).toBe(18);
    expect(money(b.total)).toBe(117.99);
    expect(res.body.data.payment.amountPaid).toBe(50);
    expect(res.body.data.payment.balanceDue).toBe(67.99);
    expect(b.paymentStatus).toBe('pending');
  });

  test('rejects bad input: negative prices and discounts above the price', async () => {
    const base = { locationId: loc1.id, customerName: 'X', customerPhone: phone() };
    expect((await as(adminToken).post('/admin/pos/create-order', { ...base, items: [{ name: 'Shirt', pricingMode: 'individual', garments: [{ price: -5 }] }] })).status).toBe(422);
    expect((await as(adminToken).post('/admin/pos/create-order', { ...base, items: [{ name: 'Shirt', pricingMode: 'individual', garments: [{ price: 50, discount: 60 }] }] })).status).toBe(422);
    expect((await as(adminToken).post('/admin/pos/create-order', { ...base, items: [{ name: 'Shirt', quantity: 0, price: 50 }] })).status).toBe(422);
  });
});

describe('TC07 Ten garment tags and a reprint', () => {
  test('10 tags print, a reprint keeps the same tag and is logged, and a scan finds the garment', async () => {
    const res = await as(adminToken).post('/admin/pos/create-order', {
      locationId: loc1.id, customerName: 'Tag Test', customerPhone: phone(), paymentMethod: 'upi', paymentMethodDetail: 'UPI - Test',
      items: [{ itemId: shirt.id, name: 'Shirt', quantity: 10, price: 40 }],
    });
    expect(res.status).toBe(201);
    S.tagOrder = res.body.data.booking.id;
    const tags = res.body.data.garments.map(g => g.tagNumber);
    expect(tags).toHaveLength(10);
    expect(new Set(tags).size).toBe(10);
    expect(tags[9]).toMatch(/010$/);

    const print = await as(adminToken).post(`/admin/bookings/${S.tagOrder}/tags/print`, { size: '50x25' });
    expect(print.status).toBe(200);
    expect(print.body.data).toMatchObject({ count: 10, reprints: 0 });
    const page = await request(app).get(pathOf(print.body.data.url));
    expect(page.status).toBe(200);
    for (const t of tags) expect(page.text).toContain(t);
    expect((page.text.match(/<svg/g) || []).length).toBeGreaterThanOrEqual(10);
    expect(page.text).toContain('SHIRT - 01');

    const one = res.body.data.garments[3];
    const re = await as(adminToken).post(`/admin/bookings/${S.tagOrder}/tags/print`, { garmentIds: [one.id], reason: 'Label smudged' });
    expect(re.body.data).toMatchObject({ count: 1, reprints: 1 });
    const scan = await as(adminToken).get(`/admin/garments/by-tag/${one.tagNumber.toLowerCase()}`);
    expect(scan.status).toBe(200);
    expect(scan.body.data.garment.tagPrintCount).toBe(2);
    expect(scan.body.data.events.map(e => e.type)).toEqual(expect.arrayContaining(['created', 'tag_printed', 'tag_reprinted']));
    expect(await BookingGarment.count({ where: { bookingId: S.tagOrder } })).toBe(10);
  });

  test('garment status moves through processing with history', async () => {
    const list = await BookingGarment.findAll({ where: { bookingId: S.tagOrder }, order: [['sequence', 'ASC']] });
    const r = await as(adminToken).patch(`/admin/bookings/${S.tagOrder}/garments/status`, { status: 'washing' });
    expect(r.status).toBe(200);
    expect((await as(adminToken).patch(`/admin/garments/${list[0].id}/status`, { status: 'ironing' })).status).toBe(200);
    expect((await as(adminToken).patch(`/admin/garments/${list[0].id}/status`, { status: 'flying' })).status).toBe(422);
    const ev = await GarmentEvent.findAll({ where: { garmentId: list[0].id, type: 'status' } });
    expect(ev.map(e => e.toValue)).toEqual(expect.arrayContaining(['washing', 'ironing']));
  });
});

describe('TC08 Invoice and tag layouts', () => {
  test.each(['a4', 'a5', '80mm', '58mm'])('invoice renders at %s', async (size) => {
    const link = await as(adminToken).post(`/admin/invoices/${(await Invoice.findOne({ where: { bookingId: S.pos } })).id}/link`, { size });
    expect(link.status).toBe(200);
    const page = await request(app).get(pathOf(link.body.data.url));
    expect(page.status).toBe(200);
    expect(page.headers['cache-control']).toMatch(/no-store/);
    const inv = await Invoice.findOne({ where: { bookingId: S.pos } });
    expect(page.text).toContain(inv.invoiceNumber);
    expect(page.text).toContain('365.80');
  });

  test.each(['40x25', '50x25', '50x30', 'a4'])('tags render at %s', async (size) => {
    const print = await as(adminToken).post(`/admin/bookings/${S.pos}/tags/print`, { size });
    const page = await request(app).get(pathOf(print.body.data.url));
    expect(page.status).toBe(200);
    const [w, h] = size.split('x');
    expect(page.text).toContain(size === 'a4' ? '@page { size: A4' : `@page { size: ${w}mm ${h}mm`);
    const tag = (await BookingGarment.findOne({ where: { bookingId: S.pos } })).tagNumber;
    expect(page.text).toContain(tag);
  });

  test('a tampered or wrong-purpose print link is refused', async () => {
    const link = await as(adminToken).post(`/admin/invoices/${(await Invoice.findOne({ where: { bookingId: S.pos } })).id}/link`, {});
    const p = pathOf(link.body.data.url);
    const bad = await request(app).get(p.replace(/\/print\/invoice\/([^?]+)/, (m, tok) => `/print/invoice/${tok.slice(0, -3)}abc`));
    expect(bad.status).toBeGreaterThanOrEqual(400);
    const wrong = await request(app).get(`${API}/print/invoice/${adminToken}`);
    expect(wrong.status).toBeGreaterThanOrEqual(400);
  });

  test('settings preview renders every template from the live settings', async () => {
    for (const paperSize of ['a4', 'a5', '80mm', '58mm']) {
      const res = await as(adminToken).post('/admin/invoice-settings/preview', { kind: 'invoice', settings: { paperSize } });
      expect(res.status).toBe(200);
      expect(res.body.data.html).toContain('<html');
    }
  });
});

describe('TC09 Razorpay webhook', () => {
  let total;
  test('an invalid signature is rejected and nothing is recorded', async () => {
    total = Number((await Booking.findByPk(S.upiOrder)).total);
    const res = await sendWebhook(capture(S.upiOrder, `pay_test_${RUN}_1`, Math.round(total * 50)), { signature: 'deadbeef' });
    expect(res.status).toBe(400);
    expect(await Payment.count({ where: { bookingId: S.upiOrder } })).toBe(0);
  });

  test('a partial capture is recorded but the order stays unpaid; a repeated event is ignored', async () => {
    const half = Math.round(total * 50);
    const event = capture(S.upiOrder, `pay_test_${RUN}_1`, half);
    const eventId = `evt_test_${RUN}_partial`;
    const first = await sendWebhook(event, { eventId });
    expect(first.status).toBe(200);
    const dup = await sendWebhook(event, { eventId });
    expect(dup.status).toBe(200);
    expect(dup.body.duplicate).toBe(true);
    const sameId = await sendWebhook(event); // same payment, different event id (e.g. payment.captured after order.paid)
    expect(sameId.status).toBe(200);
    expect(await Payment.count({ where: { bookingId: S.upiOrder } })).toBe(1);
    const b = await Booking.findByPk(S.upiOrder);
    expect(Math.round(Number(b.amountPaid) * 100)).toBe(half);
    expect(b.paymentStatus).not.toBe('paid');
    expect(b.status).toBe('pending');
    expect(await Invoice.count({ where: { bookingId: S.upiOrder } })).toBe(0);
  });

  test('the remaining capture pays the order, confirms it and issues the invoice', async () => {
    const rest = Math.round(total * 100) - Math.round(total * 50);
    const res = await sendWebhook(capture(S.upiOrder, `pay_test_${RUN}_2`, rest));
    expect(res.status).toBe(200);
    const b = await Booking.findByPk(S.upiOrder);
    expect(b.paymentStatus).toBe('paid');
    expect(b.status).toBe('confirmed');
    expect(await Invoice.count({ where: { bookingId: S.upiOrder, status: 'issued' } })).toBe(1);
  });

  test('a refund is recorded once against the order', async () => {
    const refund = { event: 'refund.processed', payload: { refund: { entity: { id: `rfnd_test_${RUN}`, payment_id: `pay_test_${RUN}_1`, amount: 1000 } } } };
    expect((await sendWebhook(refund)).status).toBe(200);
    expect((await sendWebhook(refund)).status).toBe(200);
    expect(await Payment.count({ where: { bookingId: S.upiOrder, kind: 'refund' } })).toBe(1);
  });

  test('no webhook secret configured: 503, never processed unsigned', async () => {
    const secret = paymentConfig.webhookSecret;
    paymentConfig.webhookSecret = '';
    const res = await request(app).post(`${API}/payments/razorpay/webhook`).set('Content-Type', 'application/json').send('{}');
    paymentConfig.webhookSecret = secret;
    expect(res.status).toBe(503);
  });
});

describe('TC10 OTP', () => {
  const otpPhone = phone();
  test('development: the code is hashed in the database and never returned', async () => {
    const res = await request(app).post(`${API}/auth/send-otp`).send({ phone: otpPhone });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/"otp"/);
    const user = await User.findOne({ where: { phone: otpPhone, role: 'customer' } });
    ctx.users.push(user.id);
    expect(user.otp).toMatch(/^[0-9a-f]{64}$/);
    const log = await AuthAuditLog.findOne({ where: { userId: user.id, action: 'otp_send' } });
    expect(log.outcome).toBe('sent');
    expect(log.phoneMasked).toBe(`••••••${otpPhone.slice(-4)}`);
  });

  test('verify: a wrong code fails, the right code signs in', async () => {
    const user = await User.findOne({ where: { phone: otpPhone, role: 'customer' } });
    user.otp = hashOtp(otpPhone, '4829');
    user.otpExpiresAt = new Date(Date.now() + 5 * 60000);
    user.otpAttempts = 0;
    await user.save();
    const wrong = await request(app).post(`${API}/auth/verify-otp`).send({ phone: otpPhone, otp: '1111' });
    expect(wrong.status).toBeGreaterThanOrEqual(400);
    const ok = await request(app).post(`${API}/auth/verify-otp`).send({ phone: otpPhone, otp: '4829' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.token).toBeTruthy();
    const reused = await request(app).post(`${API}/auth/verify-otp`).send({ phone: otpPhone, otp: '4829' });
    expect(reused.status).toBeGreaterThanOrEqual(400);
  });

  test('production with no OTP provider: 503 instead of pretending to send', async () => {
    const saved = env.NODE_ENV;
    env.NODE_ENV = 'production';
    const p = phone();
    const res = await request(app).post(`${API}/auth/send-otp`).send({ phone: p });
    env.NODE_ENV = saved;
    const user = await User.findOne({ where: { phone: p } });
    if (user) ctx.users.push(user.id);
    expect(res.status).toBe(503);
    expect(user?.otp || null).toBeNull();
  });

  test('per-number rate limit', async () => {
    // The limiter is switched off under NODE_ENV=test (so other suites aren't throttled); switch it on here
    const saved = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    const p = phone();
    const statuses = [];
    for (let i = 0; i < 7; i += 1) statuses.push((await request(app).post(`${API}/drivers/send-otp`).send({ phone: p })).status);
    process.env.NODE_ENV = saved;
    expect(statuses.slice(0, 6).every(s => s !== 429)).toBe(true);
    expect(statuses[6]).toBe(429);
  });
});

describe('TC11 Branch isolation and roles', () => {
  test("another store's manager cannot see or change this store's orders, garments or invoices", async () => {
    const m = as(manager2Token);
    expect((await m.get(`/admin/receiving/${S.pickup}`)).status).toBe(404);
    expect((await m.get(`/admin/bookings/${S.pickup}/garments`)).status).toBe(404);
    expect((await m.post(`/admin/bookings/${S.pos}/invoice`)).status).toBe(404);
    expect((await m.get(`/admin/bookings/${S.pos}/payments`)).status).toBe(404);
    expect((await m.patch(`/admin/garments/${S.garments[0].id}`, { remarks: 'x' })).status).toBe(404);
    const tag = (await BookingGarment.findOne({ where: { bookingId: S.tagOrder } })).tagNumber;
    expect((await m.get(`/admin/garments/by-tag/${tag}`)).status).toBe(404);
    const missing = await m.get('/admin/invoices/missing');
    expect(missing.body.data.orders.every(o => o.locationId !== loc1.id)).toBe(true);
  });

  test('integrations are Super Admin only; services and backfill are store admin only', async () => {
    const m = as(manager2Token);
    expect((await m.get('/superadmin/integrations')).status).toBe(403);
    expect((await m.put('/superadmin/integrations/razorpay', { mode: 'test' })).status).toBe(403);
    expect((await as(adminToken).get('/superadmin/integrations')).status).toBe(403); // the store admin neither
    expect((await as(adminToken).get('/admin/integrations')).status).toBe(404); // moved out of the store admin API
    expect((await m.post('/admin/services', { name: 'X', code: 'X' })).status).toBe(403);
    expect((await m.post('/admin/invoices/backfill', {})).status).toBe(403);
    expect((await as(driverToken).get('/admin/invoices/missing')).status).toBe(403);
    expect((await as(customerToken).get('/superadmin/integrations')).status).toBe(403);
  });

  test('the integrations screen never returns secret values', async () => {
    const superAdmin = await User.create({ phone: `9${String(Date.now()).slice(-9)}`, role: 'superadmin', name: 'Test Super Admin', isVerified: true });
    try {
      const res = await as(generateToken({ id: superAdmin.id, role: 'superadmin' })).get('/superadmin/integrations');
      expect(res.status).toBe(200);
      const text = JSON.stringify(res.body);
      if (paymentConfig.secret) expect(text).not.toContain(paymentConfig.secret);
      expect(text).not.toContain(paymentConfig.webhookSecret);
    } finally {
      await superAdmin.destroy();
    }
  });

  test("a manager's invoice settings apply to their own store only", async () => {
    const res = await as(manager2Token).put('/admin/invoice-settings', { settings: { footer: `Other store footer ${RUN}`, companyName: 'Hijack Ltd' } });
    expect(res.status).toBe(200);
    const mine = await as(adminToken).get(`/admin/invoice-settings?locationId=${loc1.id}`);
    expect(JSON.stringify(mine.body.data)).not.toContain(`Other store footer ${RUN}`);
    const global = await as(adminToken).get('/admin/invoice-settings');
    expect(JSON.stringify(global.body.data.global || global.body.data)).not.toContain('Hijack Ltd');
  });
});

describe('TC12 Delivery with balance collection', () => {
  test('partner sees the invoice and balance, collects part by UPI and the rest in cash', async () => {
    const id = S.pickup;
    expect((await as(adminToken).patch(`/bookings/${id}/status`, { status: 'ready' })).status).toBe(200);
    expect((await as(driverToken).patch(`/drivers/orders/${id}/status`, { status: 'out_for_delivery' })).status).toBe(200);
    const sum = await as(driverToken).get(`/drivers/orders/${id}/summary`);
    expect(sum.status).toBe(200);
    const total = Number((await Booking.findByPk(id)).total);
    expect(sum.body.data.balanceDue).toBe(total);
    expect(sum.body.data.invoice.invoiceNumber).toBeTruthy();

    const d = as(driverToken);
    expect((await d.post(`/drivers/orders/${id}/payments`, { amount: 100, method: 'upi' })).status).toBe(422); // reference needed
    expect((await d.post(`/drivers/orders/${id}/payments`, { amount: total + 1, method: 'cash' })).status).toBe(422); // more than due
    const upi = { amount: 100, method: 'upi', reference: 'UTR123456789', requestId: `collect-${RUN}-1` };
    expect((await d.post(`/drivers/orders/${id}/payments`, upi)).status).toBe(201);
    const retry = await d.post(`/drivers/orders/${id}/payments`, upi);
    expect(retry.status).toBe(200);
    expect(await Payment.count({ where: { bookingId: id, method: 'upi' } })).toBe(1);

    const due = money(total - 100);
    expect((await d.patch(`/drivers/orders/${id}/status`, { status: 'delivered' })).status).toBe(422);
    const done = await d.patch(`/drivers/orders/${id}/status`, { status: 'delivered', cashCollected: due, receiverName: 'Test Customer' });
    expect(done.status).toBe(200);
    const b = await Booking.findByPk(id);
    expect(b.paymentStatus).toBe('paid');
    expect(money(b.amountPaid)).toBe(total);
    const cash = await Payment.findOne({ where: { bookingId: id, method: 'cash' } });
    expect(money(cash.amount)).toBe(due);
  });
});

describe('TC13 Duplicate protection under concurrency', () => {
  test('five simultaneous invoice requests create exactly one invoice', async () => {
    const b = await rawBooking({ status: 'confirmed', orderType: 'online', subtotal: 200, total: 200 },
      [{ itemId: trousers.id, name: trousers.name, quantity: 2, price: 100, lineTotal: 200 }]);
    const results = await Promise.all(Array.from({ length: 5 }, () => as(adminToken).post(`/admin/bookings/${b.id}/invoice`)));
    expect(results.every(r => [200, 201].includes(r.status))).toBe(true);
    expect(results.filter(r => r.body.data.created)).toHaveLength(1);
    expect(new Set(results.map(r => r.body.data.invoice.invoiceNumber)).size).toBe(1);
    expect(await Invoice.count({ where: { bookingId: b.id } })).toBe(1);
  });

  test('three simultaneous POS submits with one key create one order', async () => {
    const body = {
      locationId: loc1.id, customerName: 'Race', customerPhone: phone(), paymentMethod: 'cod', idempotencyKey: `race-${RUN}-12345678`,
      items: [{ itemId: shirt.id, name: 'Shirt', quantity: 1, price: 40 }],
    };
    const results = await Promise.all([1, 2, 3].map(() => as(adminToken).post('/admin/pos/create-order', body)));
    expect(results.every(r => [200, 201].includes(r.status))).toBe(true);
    expect(new Set(results.map(r => r.body.data.booking.id)).size).toBe(1);
    expect(await Booking.count({ where: { idempotencyKey: body.idempotencyKey } })).toBe(1);
    expect(await Payment.count({ where: { bookingId: results[0].body.data.booking.id } })).toBe(1);
  });

  test('invoice numbers are unique and every store keeps its own series', async () => {
    const rows = await Invoice.findAll({ where: { locationId: loc1.id }, attributes: ['invoiceNumber'] });
    const numbers = rows.map(r => r.invoiceNumber);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers.every(n => n.startsWith(`T${RUN}`))).toBe(true);
  });
});

describe('TC14 Regression: existing admin screens still load', () => {
  test.each([
    '/admin/dashboard', '/admin/users', '/admin/gst', '/admin/locations', '/admin/delivery-boys', '/admin/bookings/status-counts',
    '/admin/pickup/summary', '/admin/pickup/settings', '/admin/pickup/slots', '/admin/pickup/delivery-charges', '/admin/pos/orders',
    '/admin/pos/stats', '/admin/receiving/search', '/admin/services', '/admin/invoice-settings', '/admin/drivers',
    '/admin/wallet/credit-history', '/admin/pickup/audit-logs', '/bookings', '/categories',
  ])('GET %s', async (p) => {
    const res = await as(adminToken).get(p);
    expect(res.status).toBe(200);
  });

  test('customer order list and detail still work, with payment and invoice added', async () => {
    const list = await as(customerToken).get('/bookings');
    expect(list.status).toBe(200);
    const detail = await as(customerToken).get(`/bookings/${S.walletOrder}`);
    expect(detail.status).toBe(200);
    const data = detail.body.data.booking || detail.body.data;
    expect(data.payment || detail.body.data.payment).toBeTruthy();
  });

  test('partner order list still works and shows the balance', async () => {
    const res = await as(driverToken).get('/drivers/my-orders');
    expect(res.status).toBe(200);
  });
});
