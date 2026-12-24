/**
 * App card/UPI orders the store accepts (assigns a pickup partner) or confirms before the customer pays:
 * - the promo is counted with the payment that makes the order paid, whatever the order's status, and only once
 *   (checkout verify + webhook for the same payment, repeated events, a later balance payment after a re-price);
 * - an accepted unpaid card/UPI order is cash due at delivery (cashDue, the partner's amountToCollect), a pending
 *   or cancelled one is not;
 * - POST /admin/bookings/:id/assign-driver with expectedDriverId refuses a stale partner (409).
 *
 * Runs against the development database through the real Express app. Nothing reaches Razorpay: the checkout
 * check (paymentService.verifyPaidOrder) is stubbed, and webhooks are signed with a throw-away secret and carry
 * the order notes. Creates a throw-away store, customer, two partners and promo codes; all deleted in afterAll.
 *
 *   npx jest tests/integration/payment-after-accept.test.js --runInBand
 */
const request = require('supertest');
const crypto = require('crypto');
const app = require('../../src/app');
const paymentConfig = require('../../src/config/payment');
const paymentService = require('../../src/services/payment.service');
const { sequelize } = require('../../src/config/db');
const { generateToken } = require('../../src/config/jwt');
const { cashDue } = require('../../src/utils/helpers');
const {
  User, Location, Booking, BookingItem, PromoCode, UserPromoCode,
} = require('../../src/models');
const { Payment } = require('../../src/models/billing.model');

jest.setTimeout(60000);

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const API = '/api/v1';
const DAY = 24 * 60 * 60 * 1000;
const phone = () => `9${crypto.randomInt(100000000, 999999999)}`;

const ctx = { users: [], promos: [], webhookEvents: [] };
let adminToken; let store; let customer; let customerToken; let driver1; let driver1Token; let driver2;
let orderSeq = 0;

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const assign = (booking, body) => request(app).post(`${API}/admin/bookings/${booking.id}/assign-driver`).set(auth(adminToken)).send(body);

const makeUser = async (fields) => {
  const user = await User.create({ phone: phone(), isVerified: true, isProfileComplete: true, isActive: true, ...fields });
  ctx.users.push(user.id);
  return user;
};

/** A single-use promo code (once per customer, once in all) */
const newPromo = async () => {
  const promo = await PromoCode.create({
    code: `PA${RUN}${ctx.promos.length}`, title: `Test promo ${RUN}`, discountType: 'flat', discountValue: 20,
    validFrom: new Date(Date.now() - DAY), validUntil: new Date(Date.now() + 30 * DAY), usageLimit: 1, usagePerUser: 1,
  });
  ctx.promos.push(promo.id);
  return promo;
};

/** An app UPI order as checkout leaves it before the payment: pending and unpaid (₹220 − ₹20 promo = ₹200) */
const upiOrder = async (fields = {}) => {
  orderSeq += 1;
  const booking = await Booking.create({
    orderNumber: `PA${RUN}-${orderSeq}`, userId: customer.id, locationId: store.id, orderType: 'online', orderSource: 'app',
    customerName: `Pay ${RUN}`, customerPhone: customer.phone, paymentMethod: 'upi', paymentStatus: 'pending', status: 'pending',
    subtotal: 220, discount: 20, total: 200, ...fields,
  });
  await BookingItem.create({ bookingId: booking.id, name: 'Shirt', quantity: 2, price: 110, lineTotal: 220 });
  return booking;
};

/** Checkout verify for a Razorpay payment of `rupees`; the gateway check is stubbed to a paid order for this booking */
const verify = async (booking, paymentId, rupees) => {
  const orderId = `order_pa_${RUN}_${paymentId}`;
  const spy = jest.spyOn(paymentService, 'verifyPaidOrder').mockResolvedValue({
    id: orderId, status: 'paid', amount: Math.round(rupees * 100), amount_paid: Math.round(rupees * 100),
    notes: { purpose: 'booking', bookingId: booking.id, userId: customer.id },
  });
  try {
    return await request(app).post(`${API}/bookings/${booking.id}/verify-payment`).set(auth(customerToken))
      .send({ razorpayOrderId: orderId, razorpayPaymentId: paymentId, razorpaySignature: 'stubbed' });
  } finally {
    spy.mockRestore();
  }
};

/** A signed Razorpay webhook capturing `rupees` for the booking (order notes included, so no gateway lookup) */
const webhook = (booking, paymentId, rupees, { eventId, event = 'order.paid' } = {}) => {
  const raw = JSON.stringify({
    event,
    payload: {
      payment: { entity: { id: paymentId, amount: Math.round(rupees * 100), currency: 'INR', status: 'captured', order_id: `order_pa_${RUN}_${paymentId}`, method: 'upi' } },
      order: { entity: { id: `order_pa_${RUN}_${paymentId}`, notes: { purpose: 'booking', bookingId: booking.id } } },
    },
  });
  const id = eventId || `evt_pa_${RUN}_${crypto.randomBytes(4).toString('hex')}`;
  if (!ctx.webhookEvents.includes(id)) ctx.webhookEvents.push(id);
  return request(app).post(`${API}/payments/razorpay/webhook`)
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Event-Id', id)
    .set('X-Razorpay-Signature', crypto.createHmac('sha256', paymentConfig.webhookSecret).update(raw).digest('hex'))
    .send(raw);
};

/** How often the promo has been used: in all, and by the test customer */
const promoUses = async (promo) => {
  const [p, mine] = await Promise.all([
    PromoCode.findByPk(promo.id),
    UserPromoCode.findOne({ where: { userId: customer.id, promoCodeId: promo.id } }),
  ]);
  return { total: p.usedCount, customer: mine ? mine.usedCount : 0 };
};

const applyPromo = (promo) => request(app).post(`${API}/promocodes/apply`).set(auth(customerToken)).send({ code: promo.code, orderAmount: 500 });

/** The test partner's order as the driver app gets it */
const driverView = async (booking) => {
  const res = await request(app).get(`${API}/drivers/my-orders`).set(auth(driver1Token));
  expect(res.status).toBe(200);
  return res.body.data.find(o => o.id === booking.id);
};

const savedWebhookSecret = paymentConfig.webhookSecret;

beforeAll(async () => {
  const admin = await User.findOne({ where: { role: 'admin', isActive: true } });
  if (!admin) throw new Error('The dev database needs an active admin user');
  adminToken = generateToken({ id: admin.id, role: 'admin' });

  store = await Location.create({
    name: `Pay Store ${RUN}`, code: `P${RUN}`, invoicePrefix: `P${RUN}`,
    pincode: `9${crypto.randomInt(10000, 99999)}`, city: 'Hyderabad', state: 'Telangana', isActive: true,
  });
  customer = await makeUser({ role: 'customer', name: `Pay Customer ${RUN}` });
  customerToken = generateToken({ id: customer.id, role: 'customer' });
  driver1 = await makeUser({ role: 'driver', name: `Pay Partner A ${RUN}`, locationId: store.id });
  driver1Token = generateToken({ id: driver1.id, role: 'driver' });
  driver2 = await makeUser({ role: 'driver', name: `Pay Partner B ${RUN}`, locationId: store.id });

  paymentConfig.webhookSecret = `whsec_pa_${RUN}_${crypto.randomBytes(8).toString('hex')}`;
});

afterAll(async () => {
  paymentConfig.webhookSecret = savedWebhookSecret;
  const q = (sql, replacements) => sequelize.query(sql, { replacements });
  const bookingIds = store ? (await Booking.findAll({ where: { locationId: store.id }, attributes: ['id'] })).map(b => b.id) : [];
  if (bookingIds.length) {
    await q('DELETE FROM payments WHERE booking_id IN (:bookingIds)', { bookingIds });
    await q('UPDATE invoices SET supersedes_id = NULL WHERE booking_id IN (:bookingIds)', { bookingIds });
    await q('DELETE FROM invoices WHERE booking_id IN (:bookingIds)', { bookingIds });
    await q('DELETE FROM bookings WHERE id IN (:bookingIds)', { bookingIds }); // items and history go with them
  }
  if (ctx.webhookEvents.length) await q("DELETE FROM payment_webhook_events WHERE provider = 'razorpay' AND event_id IN (:ids)", { ids: ctx.webhookEvents });
  if (ctx.promos.length) {
    await q('DELETE FROM user_promo_codes WHERE promo_code_id IN (:ids)', { ids: ctx.promos });
    await q('DELETE FROM promo_codes WHERE id IN (:ids)', { ids: ctx.promos });
  }
  if (ctx.users.length) {
    await q('DELETE FROM notifications WHERE user_id IN (:users)', { users: ctx.users });
    await q('DELETE FROM users WHERE id IN (:users)', { users: ctx.users });
  }
  if (store) {
    await q('DELETE FROM invoice_settings WHERE location_id = :id', { id: store.id });
    await q('DELETE FROM locations WHERE id = :id', { id: store.id });
  }
});

describe('Promo counted with the payment, after the store accepted the order', () => {
  let promo; let order;

  test('accepting a pending UPI order (assign a partner) does not count its promo', async () => {
    promo = await newPromo();
    order = await upiOrder({ promoCodeId: promo.id });
    const res = await assign(order, { driverId: driver1.id, expectedDriverId: null });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('pickup_scheduled');
    expect(await promoUses(promo)).toEqual({ total: 0, customer: 0 });
  });

  test('the checkout verify counts it once; the order keeps its accepted status', async () => {
    const res = await verify(order, `pay_pa_${RUN}_a1`, 200);
    expect(res.status).toBe(200);
    expect(res.body.data.paymentStatus).toBe('paid');
    expect(res.body.data.status).toBe('pickup_scheduled');
    expect(await promoUses(promo)).toEqual({ total: 1, customer: 1 });
    // The single-use code can't be used again
    const again = await applyPromo(promo);
    expect(again.status).toBe(400);
  });

  test('a repeated verify, then the webhook for the same payment (and its retries) count nothing more', async () => {
    expect((await verify(order, `pay_pa_${RUN}_a1`, 200)).status).toBe(200);
    const eventId = `evt_pa_${RUN}_a1`;
    const first = await webhook(order, `pay_pa_${RUN}_a1`, 200, { eventId });
    expect(first.status).toBe(200);
    const retry = await webhook(order, `pay_pa_${RUN}_a1`, 200, { eventId });
    expect(retry.body.duplicate).toBe(true);
    expect((await webhook(order, `pay_pa_${RUN}_a1`, 200, { event: 'payment.captured' })).status).toBe(200);
    expect(await Payment.count({ where: { bookingId: order.id } })).toBe(1);
    expect(await promoUses(promo)).toEqual({ total: 1, customer: 1 });
    const row = await Booking.findByPk(order.id);
    expect(row.status).toBe('pickup_scheduled');
    expect(row.paymentStatus).toBe('paid');
  });

  test('re-priced up after the payment: paying the balance makes it paid again without counting the promo again', async () => {
    // As garment pricing leaves it: a higher total, so the order is unpaid again with ₹50 due
    await Booking.update({ total: 250, paymentStatus: 'pending' }, { where: { id: order.id } });
    const res = await verify(order, `pay_pa_${RUN}_a2`, 50);
    expect(res.status).toBe(200);
    expect(res.body.data.paymentStatus).toBe('paid');
    expect(await promoUses(promo)).toEqual({ total: 1, customer: 1 });
  });
});

describe('Promo counted with the payment, after the store confirmed the order', () => {
  let promo; let order;

  test('the webhook capture counts it once; the order stays confirmed', async () => {
    promo = await newPromo();
    order = await upiOrder({ promoCodeId: promo.id });
    const confirm = await request(app).patch(`${API}/bookings/${order.id}/status`).set(auth(adminToken)).send({ status: 'confirmed' });
    expect(confirm.status).toBe(200);
    expect(await promoUses(promo)).toEqual({ total: 0, customer: 0 });
    // The promo is still free to use while the order is unpaid
    expect((await applyPromo(promo)).status).toBe(200);

    const eventId = `evt_pa_${RUN}_b1`;
    expect((await webhook(order, `pay_pa_${RUN}_b1`, 200, { eventId })).status).toBe(200);
    const row = await Booking.findByPk(order.id);
    expect(row.paymentStatus).toBe('paid');
    expect(row.status).toBe('confirmed');
    expect(await promoUses(promo)).toEqual({ total: 1, customer: 1 });

    // The same event again, the same payment under another event, and the app's verify arriving after it
    expect((await webhook(order, `pay_pa_${RUN}_b1`, 200, { eventId })).body.duplicate).toBe(true);
    expect((await webhook(order, `pay_pa_${RUN}_b1`, 200, { event: 'payment.captured' })).status).toBe(200);
    const late = await verify(order, `pay_pa_${RUN}_b1`, 200);
    expect(late.status).toBe(200);
    expect(late.body.message).toBe('Payment already verified');
    expect(await promoUses(promo)).toEqual({ total: 1, customer: 1 });
  });

  test('re-priced up after the payment: the webhook for the balance does not count the promo again', async () => {
    await Booking.update({ total: 230, paymentStatus: 'pending' }, { where: { id: order.id } });
    expect((await webhook(order, `pay_pa_${RUN}_b2`, 30)).status).toBe(200);
    expect((await Booking.findByPk(order.id)).paymentStatus).toBe('paid');
    expect(await promoUses(promo)).toEqual({ total: 1, customer: 1 });
  });
});

describe('Promo on a still-pending order (unchanged)', () => {
  test('a part capture, then the rest: the order is confirmed and the promo counted once', async () => {
    const promo = await newPromo();
    const order = await upiOrder({ promoCodeId: promo.id });
    expect((await webhook(order, `pay_pa_${RUN}_c1`, 120)).status).toBe(200);
    let row = await Booking.findByPk(order.id);
    expect(row.status).toBe('pending');
    expect(row.paymentStatus).not.toBe('paid');
    expect(await promoUses(promo)).toEqual({ total: 0, customer: 0 });

    const res = await verify(order, `pay_pa_${RUN}_c2`, 80);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('confirmed');
    expect(await promoUses(promo)).toEqual({ total: 1, customer: 1 });
    expect((await webhook(order, `pay_pa_${RUN}_c2`, 80)).status).toBe(200);
    row = await Booking.findByPk(order.id);
    expect(row.paymentStatus).toBe('paid');
    expect(await promoUses(promo)).toEqual({ total: 1, customer: 1 });
  });
});

describe('Cash due at delivery for an accepted unpaid UPI order', () => {
  test('cashDue: the total once accepted / confirmed, 0 while pending, cancelled or paid', async () => {
    const accepted = await upiOrder();
    expect((await assign(accepted, { driverId: driver1.id })).status).toBe(200);
    const pending = await upiOrder();
    const cancelled = await upiOrder({ status: 'cancelled' });
    const confirmed = await upiOrder({ status: 'confirmed' });

    expect(cashDue(await Booking.findByPk(accepted.id))).toBe(200);
    expect(cashDue(await Booking.findByPk(confirmed.id))).toBe(200);
    expect(cashDue(await Booking.findByPk(pending.id))).toBe(0);
    expect(cashDue(await Booking.findByPk(cancelled.id))).toBe(0);

    // The same rule on plain rows: card too; a part-paid one owes its balance; a paid one or a store (POS) order nothing
    const base = { orderType: 'online', paymentMethod: 'card', paymentStatus: 'pending', status: 'picked_up', total: 300, amountPaid: 0 };
    expect(cashDue(base)).toBe(300);
    expect(cashDue({ ...base, amountPaid: 100 })).toBe(200);
    expect(cashDue({ ...base, paymentStatus: 'paid', amountPaid: 300 })).toBe(0);
    expect(cashDue({ ...base, orderType: 'offline' })).toBe(0);
    expect(cashDue({ ...base, paymentMethod: 'wallet' })).toBe(0);
    expect(cashDue({ ...base, status: 'pending' })).toBe(0);
    expect(cashDue({ ...base, status: 'cancelled' })).toBe(0);
    expect(cashDue({ ...base, paymentMethod: 'cod', status: 'pending' })).toBe(300);

    // The partner app shows it to collect
    expect((await driverView(accepted)).amountToCollect).toBe(200);
  });

  test('once the customer pays in the app, nothing is left to collect', async () => {
    const order = await upiOrder();
    expect((await assign(order, { driverId: driver1.id })).status).toBe(200);
    expect((await driverView(order)).amountToCollect).toBe(200);
    expect((await verify(order, `pay_pa_${RUN}_d1`, 200)).status).toBe(200);
    expect(cashDue(await Booking.findByPk(order.id))).toBe(0);
    expect((await driverView(order)).amountToCollect).toBe(0);
  });
});

describe('Assign partner: expectedDriverId (lost-update check)', () => {
  let order;
  const partnerOf = async () => (await Booking.findByPk(order.id)).driverId;

  beforeAll(async () => {
    order = await upiOrder();
  });

  test('null matches an order without a partner', async () => {
    const res = await assign(order, { driverId: driver1.id, expectedDriverId: null });
    expect(res.status).toBe(200);
    expect(await partnerOf()).toBe(driver1.id);
  });

  test('a stale partner is refused (409) and the partner is unchanged', async () => {
    for (const expectedDriverId of [driver2.id, null]) {
      const res = await assign(order, { driverId: driver2.id, expectedDriverId });
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Someone else just changed the partner for this order. Refresh and try again.');
      expect(await partnerOf()).toBe(driver1.id);
    }
  });

  test('the current partner (any letter case) lets the change through', async () => {
    const res = await assign(order, { driverId: driver2.id, expectedDriverId: driver1.id.toUpperCase() });
    expect(res.status).toBe(200);
    expect(res.body.data.driverId).toBe(driver2.id);
    expect(await partnerOf()).toBe(driver2.id);
  });

  test('without the key there is no check, as before', async () => {
    const res = await assign(order, { driverId: driver1.id });
    expect(res.status).toBe(200);
    expect(await partnerOf()).toBe(driver1.id);
  });

  test('an expectedDriverId that is not a partner id or null is a 422', async () => {
    for (const expectedDriverId of ['not-an-id', 42, '', false]) {
      const res = await assign(order, { driverId: driver2.id, expectedDriverId });
      expect(res.status).toBe(422);
    }
    expect(await partnerOf()).toBe(driver1.id);
  });
});
